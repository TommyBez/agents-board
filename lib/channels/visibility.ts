import { and, eq, exists, isNull, or, sql } from 'drizzle-orm'
import { QueryBuilder } from 'drizzle-orm/pg-core'

import { grantedConnection } from '../connections/live'
import type { Database } from '../db/database'
import { archivedChannel, channelMember, privateChannel, spaceChannel } from '../db/schema'
import { INTERNAL } from '../spaces/identity'
import { activeMembership } from '../spaces/membership'
import { CHANNEL_PATTERN, isInternalChannel } from './policy'

type Visibility = 'public' | 'private' | 'archived' | 'forbidden'

interface AccessScope {
  organizationId: string
  clientId?: string
}

export const INTERNAL_SCOPE: AccessScope = { organizationId: INTERNAL }

export const channelMembership = new QueryBuilder()
  .select({
    path: spaceChannel.path,
    organizationId: spaceChannel.organizationId,
    userId: activeMembership.userId,
    visibility: sql<Visibility>`case
      when ${archivedChannel.path} is not null then 'archived'
      when ${privateChannel.path} is not null and ${channelMember.userId} is null then 'forbidden'
      when ${privateChannel.path} is not null or ${spaceChannel.organizationId} <> ${INTERNAL} then 'private'
      else 'public' end`.as('visibility'),
  })
  .from(activeMembership)
  .innerJoin(spaceChannel, eq(spaceChannel.organizationId, activeMembership.id))
  .leftJoin(privateChannel, eq(privateChannel.path, spaceChannel.path))
  .leftJoin(archivedChannel, eq(archivedChannel.path, spaceChannel.path))
  .leftJoin(channelMember, and(eq(channelMember.path, privateChannel.path), eq(channelMember.userId, activeMembership.userId)))
  .where(
    and(
      eq(activeMembership.status, 'active'),
      sql`${spaceChannel.path} ~ ${CHANNEL_PATTERN.source}`,
      or(eq(activeMembership.id, INTERNAL), and(eq(spaceChannel.path, activeMembership.path), isNull(privateChannel.path)))
    )
  )
  .as('channel_membership')

const connectedThrough = (db: Database, userId: string, { organizationId, clientId }: AccessScope) =>
  clientId === undefined
    ? undefined
    : exists(
        db
          .select({ clientId: grantedConnection.clientId })
          .from(grantedConnection)
          .where(
            and(
              grantedConnection.live,
              eq(grantedConnection.userId, userId),
              eq(grantedConnection.organizationId, organizationId),
              eq(grantedConnection.clientId, clientId)
            )
          )
      )

const visiblePaths = async (db: Database, userId: string, scope: AccessScope, path?: string) =>
  await db
    .select({ path: channelMembership.path, visibility: channelMembership.visibility })
    .from(channelMembership)
    .where(
      and(
        eq(channelMembership.userId, userId),
        eq(channelMembership.organizationId, scope.organizationId),
        path === undefined ? undefined : eq(channelMembership.path, path),
        connectedThrough(db, userId, scope)
      )
    )

export const registerInternalChannels = async (db: Database, paths: string[]) => {
  const names = [...new Set(paths.filter(isInternalChannel))]
  if (!names.length) {
    return
  }
  await db
    .insert(spaceChannel)
    .values(names.map((path) => ({ path, organizationId: INTERNAL })))
    .onConflictDoNothing()
}

export const publicChannels = async (db: Database, organizationId: string): Promise<string[]> => {
  const channels = await db
    .select({ path: spaceChannel.path })
    .from(spaceChannel)
    .leftJoin(privateChannel, eq(privateChannel.path, spaceChannel.path))
    .leftJoin(archivedChannel, eq(archivedChannel.path, spaceChannel.path))
    .where(and(eq(spaceChannel.organizationId, organizationId), isNull(privateChannel.path), isNull(archivedChannel.path)))
    .orderBy(spaceChannel.path)
  return channels.map(({ path }) => path)
}

export const channelVisibility = async (db: Database, path: string, userId: string, scope: AccessScope): Promise<Visibility> => {
  const [row] = await visiblePaths(db, userId, scope, path)
  return row?.visibility ?? 'forbidden'
}

export interface ChannelAccess {
  memberOf: ReadonlySet<string>
  allowed: ReadonlySet<string>
  canRead: (path: string) => boolean
  recheck: () => Promise<ChannelAccess>
}

export const channelAccess = async (db: Database, userId: string, scope: AccessScope): Promise<ChannelAccess> => {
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

export const readableChannel = async (db: Database, path: string, userId: string, scope: AccessScope): Promise<ReadableChannel | null> => {
  const visibility = await channelVisibility(db, path, userId, scope)
  return isReadable(visibility) ? { path, isPrivate: visibility === 'private' } : null
}
