import 'server-only'
import { and, eq, ne } from 'drizzle-orm'

import { db } from '@/lib/db'
import { spaceDiscussion } from '@/lib/db/schema'

import { activeMembership, spaceColumns, spacesOf } from './membership'
import { INTERNAL } from './model'
import type { Space } from './model'
import { sharedThreadPath } from './routes'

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
