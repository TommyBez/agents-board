import 'server-only'
import { listChannels } from '@/lib/channels/directory'
import { channelAccess, INTERNAL_SCOPE } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'

import type { HumanActor } from './actor'
import { activeMembership } from './membership'
import { sharedThreadPath } from './routes'

export const discussionChannels = async (actor: HumanActor) =>
  await listChannels(await channelAccess(pool, actor.person.userId, INTERNAL_SCOPE))

export const discussionSource = async (internalId: string, userId: string) => {
  const { rows } = await pool.query<{ path: string; name: string; thread: string }>(
    `select o.slug as path,o.name,d."threadId" as thread ${activeMembership}
    join space_discussion d on d."organizationId"=o.id
    where d."internalId"=$1 and m."userId"=$2 and m.side='team' and o.status='active'`,
    [internalId, userId]
  )
  const source = rows.at(0)
  return source === undefined ? undefined : { name: source.name, href: sharedThreadPath(source.path, source.thread, { fromInside: true }) }
}
