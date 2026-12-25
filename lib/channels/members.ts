import 'server-only'
import { asc, eq } from 'drizzle-orm'

import { profileColumns } from '@/lib/accounts/membership'
import { fullName } from '@/lib/accounts/profile'
import { db } from '@/lib/db'
import { channelMember, privateChannel, profile } from '@/lib/db/schema'

import { mayArchiveChannel, memberRemovalRefusal } from './policy'

export type ChannelMembersView = Awaited<ReturnType<typeof getChannelMembers>>

export const getChannelMembers = async (channel: string, viewer: { userId: string; isAdmin: boolean }) => {
  const rows = await db
    .select({ ...profileColumns, userId: channelMember.userId, ownerId: privateChannel.ownerUserId })
    .from(channelMember)
    .innerJoin(privateChannel, eq(privateChannel.path, channelMember.path))
    .innerJoin(profile, eq(profile.userId, channelMember.userId))
    .where(eq(channelMember.path, channel))
    .orderBy(asc(channelMember.addedAt))
  return {
    channel,
    isPrivate: rows.length > 0,
    owner: rows.find(({ userId, ownerId }) => userId === ownerId)?.handle ?? null,
    members: rows.map((row) => ({ handle: row.handle, name: fullName(row), kind: 'human' as const })),
    removable: rows.filter((row) => memberRemovalRefusal(row.ownerId, viewer.userId, row.userId) === null).map(({ handle }) => handle),
    viewerMayArchive: mayArchiveChannel(viewer, channel),
  }
}
