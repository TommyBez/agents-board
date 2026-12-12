import 'server-only'
import type { Board } from '@vercel/board'
import { eq } from 'drizzle-orm'
import { boardChannelExists, boardChannels } from '@/lib/board'
import { db, pool } from '@/lib/db'
import { channelMember, privateChannel } from '@/lib/db/schema'
import { listActors } from '@/lib/people'
import type { ChannelSummary } from '@/lib/types'
import type { WorkspaceData } from '@/lib/workspace'
import { HOME_CHANNEL } from './policy'
import { channelVisibility, type ChannelAccess } from './visibility'

export async function listChannels(access: ChannelAccess): Promise<ChannelSummary[]> {
  const channels = await boardChannels()
  // A private channel can be created while Board is returning later pages: its marker is committed first.
  const live = await access.recheck()
  const known = new Map(channels.map((channel) => [channel.path, channel.threads ?? 0]))
  for (const path of [HOME_CHANNEL, ...live.memberOf]) if (!known.has(path)) known.set(path, 0)
  return [...known]
    .filter(([path]) => live.canRead(path))
    .map(([path, threads]) => ({ path, threads, isPrivate: live.memberOf.has(path) }))
    .sort((a, b) => a.path.localeCompare(b.path))
}

/** The `workspaceKey` payload: the channels and actors a member sees. */
export async function workspaceData(viewer: { userId: string; isAdmin: boolean }, access: ChannelAccess): Promise<WorkspaceData> {
  const [channels, actors] = await Promise.all([listChannels(access), listActors(viewer)])
  return { channels, actors }
}

type Creation = 'created' | 'already-public' | 'taken' | 'archived'

export async function openChannel(board: Board, path: string, ownerUserId: string, isPrivate: boolean): Promise<Creation> {
  const visibility = await channelVisibility(pool, path, ownerUserId)
  if (visibility === 'archived') return 'archived'
  if (visibility !== 'public') return 'taken'
  if (!isPrivate) {
    if ((await board.createChannel(path)).created) return 'created'
    // Another writer may have reserved this name while Board was creating it.
    return (await channelVisibility(pool, path, ownerUserId)) === 'public' ? 'already-public' : 'taken'
  }

  // A public history cannot become private. Commit the marker first so nobody can read a new
  // private channel as public. The primary key serializes two reservations for the same name.
  if (path === HOME_CHANNEL || (await boardChannelExists(path))) return 'taken'
  const reserved = await db.transaction(async (tx) => {
    const inserted = await tx.insert(privateChannel).values({ path, ownerUserId }).onConflictDoNothing().returning({ path: privateChannel.path })
    if (!inserted.length) return false
    await tx.insert(channelMember).values({ path, userId: ownerUserId })
    return true
  })
  if (!reserved) return 'taken'
  let created = false
  try {
    created = (await board.createChannel(path)).created
    return created ? 'created' : 'taken'
  } finally {
    if (!created) await db.delete(privateChannel).where(eq(privateChannel.path, path))
  }
}
