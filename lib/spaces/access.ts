import 'server-only'
import { and, eq, ne } from 'drizzle-orm'

import { db } from '@/lib/db'

import { INTERNAL } from './identity'
import { activeMembership, spaceColumns, spacesOf } from './membership'
import type { Space } from './model'

export const isOpen = (space: Space) => space.status === 'active'
export const isReachable = (space: Space) => isOpen(space) || space.manager

export const membership = async (userId: string, path: string): Promise<Space | null> => {
  const [space] = await db
    .select(spaceColumns)
    .from(activeMembership)
    .where(and(eq(activeMembership.userId, userId), eq(activeMembership.path, path), ne(activeMembership.id, INTERNAL)))
  return space ?? null
}

export const openSpace = async (userId: string, path: string): Promise<Space | null> => {
  const space = await membership(userId, path)
  return space && isOpen(space) ? space : null
}

export const managedSpace = async (userId: string, path: string): Promise<Space | null> => {
  const space = await membership(userId, path)
  return space?.manager === true ? space : null
}

export const reachableSpaces = async (userId: string): Promise<Space[]> => {
  const spaces = await spacesOf(db, userId)
  return spaces.filter(isReachable)
}

export const openSpaces = async (userId: string): Promise<Space[]> => {
  const spaces = await spacesOf(db, userId)
  return spaces.filter(isOpen)
}

export const isInternalMember = async (userId: string): Promise<boolean> => {
  const spaces = await openSpaces(userId)
  return spaces.some((space) => space.id === INTERNAL)
}
