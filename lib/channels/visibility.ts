import type { Queryable } from '../db/queryable'
import { INTERNAL, SHARED_PATH } from '../spaces/model'
import { CHANNEL_PATTERN } from './policy'

type Visibility = 'public' | 'private' | 'archived' | 'forbidden'

export interface AccessScope {
  organizationId?: string
  clientId?: string
}

export const channelMemberships = `
  select c.path, c."organizationId", m."userId", m."canConnect",
    case when a.path is not null then 'archived'
         when p.path is not null and cm."userId" is null then 'forbidden'
         when p.path is not null or c."organizationId" <> 'interno' then 'private'
         else 'public' end as visibility
  from space_channel c
  join organization o on o.id = c."organizationId" and o.status = 'active'
  join member m on m."organizationId" = o.id
  join "user" u on u.id = m."userId" and u."suspendedAt" is null
  left join private_channel p on p.path = c.path
  left join archived_channel a on a.path = c.path
  left join channel_member cm on cm.path = p.path and cm."userId" = m."userId"
  where c.path ~ '${CHANNEL_PATTERN.source}'
    and (o.id = 'interno' or (c.path = o.slug and p.path is null))
`

async function visiblePaths(db: Queryable, userId: string, scope: AccessScope, path?: string) {
  const { rows } = await db.query<{ path: string; visibility: Visibility }>(
    `select path, visibility from (${channelMemberships}) v
     where v."userId" = $1 and v."organizationId" = $2 and ($3::text is null or path = $3)
       and ($4::text is null or (v."canConnect" and exists (
         select 1 from space_connection sc join "oauthConsent" g on g."userId" = sc."userId" and g."clientId" = sc."clientId"
         join "oauthClient" client on client."clientId" = sc."clientId" and not coalesce(client.disabled, false)
         where sc."userId" = $1 and sc."clientId" = $4 and sc."organizationId" = v."organizationId" and sc.enabled
           and g.scopes @> '["board:read"]'::jsonb)))`,
    [userId, scope.organizationId ?? INTERNAL, path ?? null, scope.clientId ?? null],
  )
  return rows
}

export async function registerInternalChannels(db: Queryable, paths: string[]) {
  const names = [...new Set(paths.filter((path) => CHANNEL_PATTERN.test(path) && !SHARED_PATH.test(path)))]
  if (!names.length) return
  await db.query(
    `insert into space_channel (path, name, "organizationId")
    select name, name, 'interno' from unnest($1::text[]) as name on conflict do nothing`,
    [names],
  )
}

export async function channelVisibility(db: Queryable, path: string, userId: string, scope: AccessScope = {}): Promise<Visibility> {
  const [row] = await visiblePaths(db, userId, scope, path)
  return row?.visibility ?? 'forbidden'
}

export interface ChannelAccess {
  memberOf: ReadonlySet<string>
  allowed: ReadonlySet<string>
  canRead(path: string): boolean
  recheck(): Promise<ChannelAccess>
}

export async function channelAccess(db: Queryable, userId: string, scope: AccessScope = {}): Promise<ChannelAccess> {
  const memberOf = new Set<string>()
  const allowed = new Set<string>()
  for (const { path, visibility } of await visiblePaths(db, userId, scope)) {
    if (!isReadable(visibility) || !CHANNEL_PATTERN.test(path)) continue
    allowed.add(path)
    if (visibility === 'private') memberOf.add(path)
  }
  return {
    memberOf,
    allowed,
    canRead: (path) => allowed.has(path),
    recheck: () => channelAccess(db, userId, scope),
  }
}

export function isReadable(visibility: Visibility): boolean {
  return visibility === 'public' || visibility === 'private'
}

export interface ReadableChannel {
  path: string
  isPrivate: boolean
}

export async function readableChannel(db: Queryable, path: string, userId: string, scope: AccessScope = {}): Promise<ReadableChannel | null> {
  const visibility = await channelVisibility(db, path, userId, scope)
  return isReadable(visibility) ? { path, isPrivate: visibility === 'private' } : null
}
