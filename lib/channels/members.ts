import 'server-only'
import { asc, eq } from 'drizzle-orm'

import { fullName } from '@/lib/accounts/profile'
import { db } from '@/lib/db'
import { channelMember, privateChannel, profile } from '@/lib/db/schema'
import type { ChannelMembersView } from '@/lib/types'

import { mayArchiveChannel, memberRemovalRefusal } from './policy'

export const getChannelMembers = async (path: string, viewer: { userId: string; isAdmin: boolean }): Promise<ChannelMembersView> => {
  const viewerMayArchive = mayArchiveChannel(viewer, path)
  const [channel] = await db
    .select({ ownerUserId: privateChannel.ownerUserId, ownerHandle: profile.handle })
    .from(privateChannel)
    .leftJoin(profile, eq(profile.userId, privateChannel.ownerUserId))
    .where(eq(privateChannel.path, path))
    .limit(1)
  if (channel === undefined) {
    return { isPrivate: false, owner: null, members: [], removable: [], viewerMayArchive }
  }

  const rows = await db
    .select({ userId: channelMember.userId, handle: profile.handle, firstName: profile.firstName, lastName: profile.lastName })
    .from(channelMember)
    .innerJoin(profile, eq(profile.userId, channelMember.userId))
    .where(eq(channelMember.path, path))
    .orderBy(asc(channelMember.addedAt))
  return {
    isPrivate: true,
    owner: channel.ownerHandle,
    members: rows.map((row) => ({ handle: row.handle, name: fullName(row.firstName, row.lastName), kind: 'human' as const })),
    removable: rows.filter((row) => memberRemovalRefusal(channel.ownerUserId, viewer.userId, row.userId) === null).map((row) => row.handle),
    viewerMayArchive,
  }
}
