import { grantedConnections, isLive } from '../connections/live'
import type { Queryable } from '../db/queryable'
import { INTERNAL } from '../spaces/identity'
import { activeMembership } from '../spaces/membership'
import { CHANNEL_PATTERN, isInternalChannel } from './policy'

type Visibility = 'public' | 'private' | 'archived' | 'forbidden'

interface AccessScope {
  organizationId: string
  clientId?: string
}

export const INTERNAL_SCOPE: AccessScope = { organizationId: INTERNAL }

export const channelMemberships = `
  select c.path, c."organizationId", m."userId",
    case when a.path is not null then 'archived'
         when p.path is not null and cm."userId" is null then 'forbidden'
         when p.path is not null or c."organizationId" <> '${INTERNAL}' then 'private'
         else 'public' end as visibility
  ${activeMembership}
  join space_channel c on c."organizationId" = o.id
  left join private_channel p on p.path = c.path
  left join archived_channel a on a.path = c.path
  left join channel_member cm on cm.path = p.path and cm."userId" = m."userId"
  where o.status = 'active' and c.path ~ '${CHANNEL_PATTERN.source}'
    and (o.id = '${INTERNAL}' or (c.path = o.slug and p.path is null))
`

const visiblePaths = async (db: Queryable, userId: string, scope: AccessScope, path?: string) => {
  const { rows } = await db.query<{ path: string; visibility: Visibility }>(
    `select path, visibility from (${channelMemberships}) v
     where v."userId" = $1 and v."organizationId" = $2 and ($3::text is null or path = $3)
       and ($4::text is null or exists (
         select 1 ${grantedConnections} where ${isLive} and sc."userId" = $1 and sc."organizationId" = $2 and sc."clientId" = $4))`,
    [userId, scope.organizationId, path ?? null, scope.clientId ?? null]
  )
  return rows
}

export const registerInternalChannels = async (db: Queryable, paths: string[]) => {
  const names = [...new Set(paths.filter(isInternalChannel))]
  if (!names.length) {
    return
  }
  await db.query(
    `insert into space_channel (path, "organizationId") select path, $2 from unnest($1::text[]) as path on conflict do nothing`,
    [names, INTERNAL]
  )
}

export const channelVisibility = async (db: Queryable, path: string, userId: string, scope: AccessScope): Promise<Visibility> => {
  const [row] = await visiblePaths(db, userId, scope, path)
  return row?.visibility ?? 'forbidden'
}

export interface ChannelAccess {
  memberOf: ReadonlySet<string>
  allowed: ReadonlySet<string>
  canRead: (path: string) => boolean
  recheck: () => Promise<ChannelAccess>
}

export const channelAccess = async (db: Queryable, userId: string, scope: AccessScope): Promise<ChannelAccess> => {
  const memberOf = new Set<string>()
  const allowed = new Set<string>()
  for (const { path, visibility } of await visiblePaths(db, userId, scope)) {
    if (!isReadable(visibility)) {
      continue
    }
    allowed.add(path)
    if (visibility === 'private') {
      memberOf.add(path)
    }
  }
  return {
    memberOf,
    allowed,
    canRead: (path) => allowed.has(path),
    recheck: async () => await channelAccess(db, userId, scope),
  }
}

export const isReadable = (visibility: Visibility): boolean => visibility === 'public' || visibility === 'private'

export interface ReadableChannel {
  path: string
  isPrivate: boolean
}

export const readableChannel = async (db: Queryable, path: string, userId: string, scope: AccessScope): Promise<ReadableChannel | null> => {
  const visibility = await channelVisibility(db, path, userId, scope)
  return isReadable(visibility) ? { path, isPrivate: visibility === 'private' } : null
}
