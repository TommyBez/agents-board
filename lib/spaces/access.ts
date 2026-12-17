import type { Queryable } from '../db/queryable'
import { INTERNAL } from './identity'
import { activeMembership, spaceColumns, spacesOf } from './membership'
import type { Space } from './model'

export const isOpen = (space: Space) => space.status === 'active'
export const isReachable = (space: Space) => isOpen(space) || space.manager

export async function membership(db: Queryable, userId: string, path: string): Promise<Space | null> {
  const { rows } = await db.query<Space>(
    `select ${spaceColumns} ${activeMembership} where m."userId" = $1 and o.slug = $2 and o.id <> $3`,
    [userId, path, INTERNAL],
  )
  return rows[0] ?? null
}

export async function openSpace(db: Queryable, userId: string, path: string): Promise<Space | null> {
  const space = await membership(db, userId, path)
  return space && isOpen(space) ? space : null
}

export async function managedSpace(db: Queryable, userId: string, path: string): Promise<Space | null> {
  const space = await membership(db, userId, path)
  return space?.manager ? space : null
}

export async function reachableSpaces(db: Queryable, userId: string): Promise<Space[]> {
  return (await spacesOf(db, userId)).filter(isReachable)
}

export async function openSpaces(db: Queryable, userId: string): Promise<Space[]> {
  return (await reachableSpaces(db, userId)).filter(isOpen)
}

export async function isInternalMember(db: Queryable, userId: string): Promise<boolean> {
  const { rows } = await db.query(`select 1 ${activeMembership} where m."userId" = $1 and o.id = $2 and o.status = 'active'`, [userId, INTERNAL])
  return rows.length > 0
}
