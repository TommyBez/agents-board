import { and, eq, exists, isNotNull, isNull, or, sql } from 'drizzle-orm'
import { QueryBuilder } from 'drizzle-orm/pg-core'

import { grantedConnection } from '../connections/live'
import type { Database } from '../db/database'
import { archivedChannel, channelMember, organization, privateChannel, spaceChannel } from '../db/schema'
import { activeMembership } from '../spaces/membership'

export interface Channel {
  path: string
  name: string
  isPrivate: boolean
  space: string
}

export interface AccessScope {
  organizationId?: string
  clientId?: string
}

export const channelMembership = new QueryBuilder()
  .select({
    path: spaceChannel.path,
    name: spaceChannel.name,
    isPrivate: sql<boolean>`${privateChannel.path} is not null`.as('isPrivate'),
    organizationId: spaceChannel.organizationId,
    space: sql<string>`${activeMembership.path}`.as('space'),
    spaceName: sql<string>`${activeMembership.name}`.as('spaceName'),
    userId: activeMembership.userId,
    side: activeMembership.side,
  })
  .from(activeMembership)
  .innerJoin(spaceChannel, eq(spaceChannel.organizationId, activeMembership.id))
  .leftJoin(privateChannel, eq(privateChannel.path, spaceChannel.path))
  .leftJoin(archivedChannel, eq(archivedChannel.path, spaceChannel.path))
  .leftJoin(channelMember, and(eq(channelMember.path, privateChannel.path), eq(channelMember.userId, activeMembership.userId)))
  .where(
    and(
      eq(activeMembership.status, 'active'),
      isNull(archivedChannel.path),
      or(isNull(privateChannel.path), isNotNull(channelMember.userId))
    )
  )
  .as('channel_membership')

const connectedThrough = (db: Database, userId: string, { clientId }: AccessScope) =>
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
              eq(grantedConnection.organizationId, channelMembership.organizationId),
              eq(grantedConnection.clientId, clientId)
            )
          )
      )

export const channelColumns = {
  path: channelMembership.path,
  name: channelMembership.name,
  isPrivate: channelMembership.isPrivate,
  space: channelMembership.space,
}

const readableChannels = async (db: Database, userId: string, scope: AccessScope, path?: string): Promise<Channel[]> =>
  await db
    .select(channelColumns)
    .from(channelMembership)
    .where(
      and(
        eq(channelMembership.userId, userId),
        scope.organizationId === undefined ? undefined : eq(channelMembership.organizationId, scope.organizationId),
        path === undefined ? undefined : eq(channelMembership.path, path),
        connectedThrough(db, userId, scope)
      )
    )

export const readableChannel = async (db: Database, path: string, userId: string, scope: AccessScope): Promise<Channel | null> => {
  const channels = await readableChannels(db, userId, scope, path)
  return channels.at(0) ?? null
}

export const channelAt = async (
  db: Database,
  path: string
): Promise<{ name: string; organizationId: string; space: string } | undefined> => {
  const [channel] = await db
    .select({ name: spaceChannel.name, organizationId: spaceChannel.organizationId, space: organization.slug })
    .from(spaceChannel)
    .innerJoin(organization, eq(organization.id, spaceChannel.organizationId))
    .where(eq(spaceChannel.path, path))
  return channel
}

export const publicChannels = async (db: Database, organizationId: string): Promise<string[]> => {
  const channels = await db
    .select({ name: spaceChannel.name })
    .from(spaceChannel)
    .leftJoin(privateChannel, eq(privateChannel.path, spaceChannel.path))
    .leftJoin(archivedChannel, eq(archivedChannel.path, spaceChannel.path))
    .where(and(eq(spaceChannel.organizationId, organizationId), isNull(privateChannel.path), isNull(archivedChannel.path)))
    .orderBy(spaceChannel.name)
  return channels.map(({ name }) => name)
}

export interface ChannelAccess {
  channels: readonly Channel[]
  allowed: ReadonlySet<string>
  canRead: (path: string) => boolean
  at: (path: string) => Channel
  named: (name: string) => Channel | undefined
  recheck: () => Promise<ChannelAccess>
}

const accessTo = (channels: Channel[], reload: () => Promise<Channel[]>): ChannelAccess => {
  const byPath = new Map(channels.map((channel) => [channel.path, channel]))
  const byName = new Map(channels.map((channel) => [channel.name, channel]))
  return {
    channels: channels.toSorted((a, b) => a.name.localeCompare(b.name)),
    allowed: new Set(byPath.keys()),
    canRead: (path) => byPath.has(path),
    at(path) {
      const channel = byPath.get(path)
      if (!channel) {
        throw new Error(`Channel ${path} is not readable`)
      }
      return channel
    },
    named: (name) => byName.get(name),
    async recheck() {
      const current = await reload()
      return accessTo(
        current.filter(({ path }) => byPath.has(path)),
        reload
      )
    },
  }
}

const publicChannelsOf = ({ channels }: ChannelAccess): Channel[] => channels.filter(({ isPrivate }) => !isPrivate)

export const publicOnly = (access: ChannelAccess): ChannelAccess =>
  accessTo(publicChannelsOf(access), async () => publicChannelsOf(await access.recheck()))

export const channelAccess = async (db: Database, userId: string, scope: AccessScope): Promise<ChannelAccess> => {
  const reload = async () => await readableChannels(db, userId, scope)
  return accessTo(await reload(), reload)
}
