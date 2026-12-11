import 'server-only'
import { and, asc, eq } from 'drizzle-orm'
import { BoardError } from '@vercel/board'
import { team } from './board'
import { db } from './db'
import { channelMember, privateChannel, profile } from './db/schema'

export interface PrivateChannelAccess {
  privatePaths: Set<string>
  memberOf: Set<string>
}

export interface ChannelMembers {
  isPrivate: boolean
  owner: string | null
  members: string[]
  viewerIsOwner: boolean
}

export async function getPrivateChannelAccess(userId: string): Promise<PrivateChannelAccess> {
  const rows = await db
    .select({ path: privateChannel.path, memberId: channelMember.userId })
    .from(privateChannel)
    .leftJoin(channelMember, and(eq(channelMember.path, privateChannel.path), eq(channelMember.userId, userId)))
  return {
    privatePaths: new Set(rows.map((row) => row.path)),
    memberOf: new Set(rows.filter((row) => row.memberId !== null).map((row) => row.path)),
  }
}

export async function isPrivateChannel(path: string): Promise<boolean> {
  const [row] = await db.select({ path: privateChannel.path }).from(privateChannel).where(eq(privateChannel.path, path)).limit(1)
  return row !== undefined
}

export async function canAccessChannel(path: string, userId: string): Promise<boolean> {
  const [row] = await db
    .select({ memberId: channelMember.userId })
    .from(privateChannel)
    .leftJoin(channelMember, and(eq(channelMember.path, privateChannel.path), eq(channelMember.userId, userId)))
    .where(eq(privateChannel.path, path))
    .limit(1)
  return row === undefined || row.memberId !== null
}

// Duck-typed because the bundler can load @vercel/board twice, which breaks `instanceof BoardError`.
export function isBoardNotFound(error: unknown): boolean {
  if (error instanceof BoardError) return error.status === 404
  return typeof error === 'object' && error !== null && 'name' in error && error.name === 'BoardError' && 'status' in error && error.status === 404
}

// Works for thread roots and replies alike: Board resolves a reply id to its parent thread.
export async function channelOfMessage(id: string): Promise<string | null> {
  if (!/^[\w-]{1,128}$/.test(id)) return null
  try {
    return (await team.thread(id)).message.channel
  } catch (error) {
    if (isBoardNotFound(error)) return null
    throw error
  }
}

export async function canAccessMessage(id: string, userId: string): Promise<boolean> {
  const channel = await channelOfMessage(id)
  return channel !== null && (await canAccessChannel(channel, userId))
}

export async function getChannelMembers(path: string, userId: string): Promise<ChannelMembers> {
  const [channel] = await db
    .select({ ownerUserId: privateChannel.ownerUserId, ownerHandle: profile.handle })
    .from(privateChannel)
    .leftJoin(profile, eq(profile.userId, privateChannel.ownerUserId))
    .where(eq(privateChannel.path, path))
    .limit(1)
  if (!channel) return { isPrivate: false, owner: null, members: [], viewerIsOwner: false }

  const rows = await db
    .select({ handle: profile.handle })
    .from(channelMember)
    .innerJoin(profile, eq(profile.userId, channelMember.userId))
    .where(eq(channelMember.path, path))
    .orderBy(asc(channelMember.addedAt))
  return {
    isPrivate: true,
    owner: channel.ownerHandle,
    members: rows.map((row) => row.handle),
    viewerIsOwner: channel.ownerUserId === userId,
  }
}

export type CreatePrivateChannelResult = 'created' | 'exists'

/**
 * Makes a private channel, all or nothing, for the web app and MCP alike. A public channel is never
 * turned private (its history was visible to everyone), so the exact name is checked on the board,
 * every page of it. The rows are written in a transaction that stays open while the board makes the
 * channel: the private_channel primary key serializes two creators of the same name, and if the board
 * fails, or answers that the channel was there already (someone made it public in between), the rows
 * are rolled back and nothing is left behind.
 *
 * `boardExists` and `createOnBoard` are the caller's, so this module stays free of the board directory.
 */
export async function createPrivateChannel(input: {
  path: string
  ownerUserId: string
  boardExists: (path: string) => Promise<boolean>
  createOnBoard: (path: string) => Promise<{ created: boolean }>
}): Promise<CreatePrivateChannelResult> {
  if (await input.boardExists(input.path)) return 'exists'
  const outcome = await db
    .transaction(async (tx) => {
      const inserted = await tx.insert(privateChannel).values({ path: input.path, ownerUserId: input.ownerUserId }).onConflictDoNothing().returning({ path: privateChannel.path })
      if (inserted.length === 0) return 'exists' as const
      await tx.insert(channelMember).values({ path: input.path, userId: input.ownerUserId }).onConflictDoNothing()
      const { created } = await input.createOnBoard(input.path)
      if (!created) throw new ChannelExistsRollback()
      return 'created' as const
    })
    .catch((error: unknown) => {
      if (error instanceof ChannelExistsRollback) return 'exists' as const
      throw error
    })
  return outcome
}

class ChannelExistsRollback extends Error {}
