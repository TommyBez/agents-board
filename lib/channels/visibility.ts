import type { Queryable } from '../db/queryable'

type Restriction = 'private' | 'archived' | 'forbidden'

// A public channel has no row. Archiving takes precedence even for the owner of a private channel.
// Next and Eve use the same query, with their own connection and a fresh user ID.
async function restrictions(db: Queryable, userId: string, path?: string) {
  const { rows } = await db.query<{ path: string; visibility: Restriction }>(
    `select coalesce(a.path, p.path) as path,
            case when a.path is not null then 'archived'
                 when m."userId" is null then 'forbidden'
                 else 'private' end as visibility
       from private_channel p
       full join archived_channel a on a.path = p.path
       left join channel_member m on m.path = p.path and m."userId" = $1
       ${path === undefined ? '' : 'where coalesce(a.path, p.path) = $2'}`,
    path === undefined ? [userId] : [userId, path],
  )
  return rows
}

export async function channelVisibility(db: Queryable, path: string, userId: string): Promise<Restriction | 'public'> {
  const [row] = await restrictions(db, userId, path)
  return row?.visibility ?? 'public'
}

export async function channelAccess(db: Queryable, userId: string) {
  const memberOf = new Set<string>()
  const denied = new Set<string>()
  for (const { path, visibility } of await restrictions(db, userId)) {
    if (visibility === 'private') memberOf.add(path)
    else denied.add(path)
  }
  return { memberOf, denied, canRead: (path: string) => !denied.has(path) }
}

export function isReadable(visibility: Restriction | 'public'): boolean {
  return visibility === 'public' || visibility === 'private'
}

export interface ReadableChannel {
  path: string
  isPrivate: boolean
}

export async function readableChannel(db: Queryable, path: string, userId: string): Promise<ReadableChannel | null> {
  const visibility = await channelVisibility(db, path, userId)
  return isReadable(visibility) ? { path, isPrivate: visibility === 'private' } : null
}
