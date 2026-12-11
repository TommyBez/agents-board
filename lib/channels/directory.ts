import 'server-only'
import type { Board, ChannelView } from '@vercel/board'
import { eq } from 'drizzle-orm'
import { team } from '@/lib/board'
import { db, pool } from '@/lib/db'
import { channelMember, privateChannel } from '@/lib/db/schema'
import type { ChannelSummary } from '@/lib/types'
import { HOME_CHANNEL } from './policy'
import { channelAccess, channelVisibility } from './visibility'

async function boardChannels(prefix?: string): Promise<ChannelView[]> {
  const channels: ChannelView[] = []
  let after: string | undefined
  do {
    const page = await team.channels({ limit: 500, prefix, after })
    channels.push(...page.channels)
    after = page.next ?? undefined
  } while (after)
  return channels
}

export async function boardChannelExists(path: string): Promise<boolean> {
  return (await boardChannels(path)).some((channel) => channel.path === path)
}

export async function listChannels(userId: string): Promise<ChannelSummary[]> {
  const channels = await boardChannels()
  // A private channel can be created while Board is returning later pages.
  const access = await channelAccess(pool, userId)
  const known = new Map(channels.map((channel) => [channel.path, channel.threads ?? 0]))
  for (const path of [HOME_CHANNEL, ...access.memberOf]) if (!known.has(path)) known.set(path, 0)
  return [...known]
    .filter(([path]) => access.canRead(path))
    .map(([path, threads]) => ({ path, threads, isPrivate: access.memberOf.has(path) }))
    .sort((a, b) => a.path.localeCompare(b.path))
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
