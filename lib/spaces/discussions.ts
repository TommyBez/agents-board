import 'server-only'
import { and, eq } from 'drizzle-orm'

import { internalAccess, listChannels } from '@/lib/channels/directory'
import { db } from '@/lib/db'
import { spaceDiscussion } from '@/lib/db/schema'

import type { HumanActor } from './actor'
import { activeMembership } from './membership'
import { sharedThreadPath } from './routes'

export const discussionChannels = async (actor: HumanActor) => await listChannels(await internalAccess(actor.person.userId))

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
