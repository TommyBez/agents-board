import 'server-only'
import { and, asc, eq } from 'drizzle-orm'

import { fullName } from '@/lib/accounts/profile'
import { db } from '@/lib/db'
import { channelMember, member as spaceMember, privateChannel, profile } from '@/lib/db/schema'
import type { SpaceSession } from '@/lib/spaces/session'
import type { ChannelMembersView } from '@/lib/types'

import { mayAddToChannel, mayArchiveChannel, mayRemoveFromChannel } from './policy'
import type { Channel } from './visibility'

export const memberIds = async (path: string): Promise<ReadonlySet<string>> => {
  const rows = await db.select({ userId: channelMember.userId }).from(channelMember).where(eq(channelMember.path, path))
  return new Set(rows.map(({ userId }) => userId))
}

export const getChannelMembers = async ({ member, space }: SpaceSession, { path, name }: Channel): Promise<ChannelMembersView> => {
  const viewerMayArchive = mayArchiveChannel(space, name)
  const [channel] = await db
    .select({ ownerUserId: privateChannel.ownerUserId, ownerHandle: profile.handle })
    .from(privateChannel)
    .leftJoin(profile, eq(profile.userId, privateChannel.ownerUserId))
    .where(eq(privateChannel.path, path))
    .limit(1)
  if (channel === undefined) {
    return { isPrivate: false, owner: null, members: [], removable: [], viewerMayAdd: false, viewerMayArchive }
  }

  const rows = await db
    .select({
      userId: channelMember.userId,
      handle: profile.handle,
      firstName: profile.firstName,
      lastName: profile.lastName,
      side: spaceMember.side,
    })
    .from(channelMember)
    .innerJoin(profile, eq(profile.userId, channelMember.userId))
    .innerJoin(spaceMember, and(eq(spaceMember.userId, channelMember.userId), eq(spaceMember.organizationId, space.id)))
    .where(eq(channelMember.path, path))
    .orderBy(asc(channelMember.addedAt))
  const viewer = { userId: member.userId, manager: space.manager, side: space.side, isMember: true }
  const { ownerUserId } = channel
  return {
    isPrivate: true,
    owner: channel.ownerHandle,
    members: rows.map((row) => ({
      handle: row.handle,
      name: fullName(row.firstName, row.lastName),
      kind: 'human' as const,
      side: row.side,
    })),
    removable: rows.filter(({ userId }) => mayRemoveFromChannel(viewer, { ownerUserId, target: userId })).map(({ handle }) => handle),
    viewerMayAdd: mayAddToChannel(viewer),
    viewerMayArchive,
  }
}
