import type { Queryable } from '../db/queryable'
import { INTERNAL } from './identity'
import { activeMembership, spaceColumns, spacesOf } from './membership'
import type { Space } from './model'

export const isOpen = (space: Space) => space.status === 'active'
export const isReachable = (space: Space) => isOpen(space) || space.manager

export const membership = async (db: Queryable, userId: string, path: string): Promise<Space | null> => {
  const { rows } = await db.query<Space>(
    `select ${spaceColumns} ${activeMembership} where m."userId" = $1 and o.slug = $2 and o.id <> $3`,
    [userId, path, INTERNAL]
  )
  return rows[0] ?? null
}

export const openSpace = async (db: Queryable, userId: string, path: string): Promise<Space | null> => {
  const space = await membership(db, userId, path)
  return space && isOpen(space) ? space : null
}

export const managedSpace = async (db: Queryable, userId: string, path: string): Promise<Space | null> => {
  const space = await membership(db, userId, path)
  return space?.manager === true ? space : null
}

export const reachableSpaces = async (db: Queryable, userId: string): Promise<Space[]> => {
  const spaces = await spacesOf(db, userId)
  return spaces.filter(isReachable)
}

export const openSpaces = async (db: Queryable, userId: string): Promise<Space[]> => {
  const spaces = await reachableSpaces(db, userId)
  return spaces.filter(isOpen)
}

export const isInternalMember = async (db: Queryable, userId: string): Promise<boolean> => {
  const { rows } = await db.query(`select 1 ${activeMembership} where m."userId" = $1 and o.id = $2 and o.status = 'active'`, [
    userId,
    INTERNAL,
  ])
  return rows.length > 0
}
