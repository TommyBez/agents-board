import 'server-only'
import type { Board } from '@vercel/board'
import { eq } from 'drizzle-orm'
import { boardChannelExists, boardChannels } from '@/lib/board'
import { db, pool } from '@/lib/db'
import { channelMember, privateChannel, spaceChannel } from '@/lib/db/schema'
import { listActors } from '@/lib/people'
import type { ChannelSummary } from '@/lib/types'
import type { WorkspaceData } from '@/lib/workspace'
import { CHANNEL_PATTERN, HOME_CHANNEL } from './policy'
import { SHARED_PATH } from '@/lib/spaces/model'
import { inStudio } from '@/lib/spaces/access'
import { channelVisibility, registerInternalChannels, type ChannelAccess } from './visibility'

export async function listChannels(access: ChannelAccess): Promise<ChannelSummary[]> {
  const channels = await boardChannels()
  const live = await access.recheck()
  const known = new Map(channels.map((channel) => [channel.path, channel.threads ?? 0]))
  for (const path of [HOME_CHANNEL, ...live.memberOf]) if (!known.has(path)) known.set(path, 0)
  return [...known]
    .filter(([path]) => live.canRead(path))
    .map(([path, threads]) => ({ path, threads, isPrivate: live.memberOf.has(path) }))
    .sort((a, b) => a.path.localeCompare(b.path))
}

export async function workspaceData(viewer: { userId: string; isAdmin: boolean }, access: ChannelAccess): Promise<WorkspaceData> {
  const [channels, actors] = await Promise.all([listChannels(access), listActors(viewer)])
  return { channels, actors }
}

export async function prepareInternalChannel(path: string, userId: string) {
  if (!CHANNEL_PATTERN.test(path) || SHARED_PATH.test(path) || !(await inStudio(pool, userId))) return
  const access = await channelVisibility(pool, path, userId)
  if (access !== 'forbidden' || (await boardChannelExists(path))) return
  await registerInternalChannels(pool, [path])
}

type Creation = 'created' | 'already-public' | 'taken' | 'archived'

export async function openChannel(board: Board, path: string, ownerUserId: string, isPrivate: boolean): Promise<Creation> {
  if (!CHANNEL_PATTERN.test(path) || SHARED_PATH.test(path) || !(await inStudio(pool, ownerUserId))) return 'taken'
  const visibility = await channelVisibility(pool, path, ownerUserId)
  if (visibility === 'archived') return 'archived'
  if (visibility === 'private') return 'taken'
  if (visibility === 'forbidden' && (await boardChannelExists(path))) return 'taken'
  if (!isPrivate) {
    if ((await board.createChannel(path)).created) {
      await registerInternalChannels(pool, [path])
      return 'created'
    }
    return (await channelVisibility(pool, path, ownerUserId)) === 'public' ? 'already-public' : 'taken'
  }

  if (path === HOME_CHANNEL || (await boardChannelExists(path))) return 'taken'
  const reserved = await db.transaction(async (tx) => {
    const inserted = await tx.insert(privateChannel).values({ path, ownerUserId }).onConflictDoNothing().returning({ path: privateChannel.path })
    if (!inserted.length) return false
    await tx.insert(channelMember).values({ path, userId: ownerUserId })
    const mapped = await tx
      .insert(spaceChannel)
      .values({ path, name: path, organizationId: 'interno' })
      .onConflictDoNothing()
      .returning({ path: spaceChannel.path })
    return { mapped: mapped.length > 0 }
  })
  if (!reserved) return 'taken'
  let created = false
  try {
    created = (await board.createChannel(path)).created
    return created ? 'created' : 'taken'
  } finally {
    if (!created)
      await db.transaction(async (tx) => {
        if (reserved.mapped) await tx.delete(spaceChannel).where(eq(spaceChannel.path, path))
        await tx.delete(privateChannel).where(eq(privateChannel.path, path))
      })
  }
}
