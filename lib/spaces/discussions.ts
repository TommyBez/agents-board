import 'server-only'
import { and, eq } from 'drizzle-orm'

import { channelAccess, INTERNAL_SCOPE } from '@/lib/channels/visibility'
import { db } from '@/lib/db'
import { spaceDiscussion } from '@/lib/db/schema'
import type { ChannelSummary } from '@/lib/types'

import type { HumanActor } from './actor'
import { activeMembership } from './membership'
import { sharedThreadPath } from './routes'

export const discussionChannels = async (actor: HumanActor): Promise<ChannelSummary[]> => {
  const { channels } = await channelAccess(db, actor.person.userId, INTERNAL_SCOPE)
  return channels.map(({ name, isPrivate }) => ({ name, isPrivate }))
}

export const discussionSource = async (internalId: string, userId: string) => {
  const [source] = await db
    .select({ path: activeMembership.path, name: activeMembership.name, thread: spaceDiscussion.threadId })
    .from(activeMembership)
    .innerJoin(spaceDiscussion, eq(spaceDiscussion.organizationId, activeMembership.id))
    .where(
      and(
        eq(spaceDiscussion.internalId, internalId),
        eq(activeMembership.userId, userId),
        eq(activeMembership.side, 'team'),
        eq(activeMembership.status, 'active')
      )
    )
  return source === undefined ? undefined : { name: source.name, href: sharedThreadPath(source.path, source.thread, { fromInside: true }) }
}
