import 'server-only'
import { and, eq } from 'drizzle-orm'

import type { Database } from '../db/database'
import { isShared } from './identity'
import { activeMembership, spaceColumns, spacesOf } from './membership'
import type { Space, SpaceOption } from './model'

export const isOpen = (space: Space) => space.status === 'active'
export const isReachable = (space: Space) => isOpen(space) || space.manager

export const membership = async (db: Database, userId: string, path: string): Promise<Space | null> => {
  const [space] = await db
    .select(spaceColumns)
    .from(activeMembership)
    .where(and(eq(activeMembership.userId, userId), eq(activeMembership.path, path)))
  return space ?? null
}

export const openSpace = async (db: Database, userId: string, path: string): Promise<Space | null> => {
  const space = await membership(db, userId, path)
  return space && isShared(space) && isOpen(space) ? space : null
}

export const managedSpace = async (db: Database, userId: string, path: string): Promise<Space | null> => {
  const space = await membership(db, userId, path)
  return space?.manager === true ? space : null
}

export const reachableSpaces = async (db: Database, userId: string): Promise<Space[]> => {
  const spaces = await spacesOf(db, userId)
  return spaces.filter(isReachable)
}

export const openSpaces = async (db: Database, userId: string): Promise<Space[]> => {
  const spaces = await reachableSpaces(db, userId)
  return spaces.filter(isOpen)
}

export const invitingSpaces = async (db: Database, userId: string): Promise<SpaceOption[]> => {
  const spaces = await openSpaces(db, userId)
  return spaces.filter(({ manager }) => manager).map(({ id, name, path, side }) => ({ id, name, path, side }))
}
