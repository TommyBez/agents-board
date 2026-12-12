import 'server-only'
import { asc, eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { channelMember, privateChannel, profile } from '@/lib/db/schema'
import type { ChannelMembersView } from '@/lib/types'
import { mayArchiveChannel, memberRemovalRefusal } from './policy'

export async function getChannelMembers(path: string, viewer: { userId: string; isAdmin: boolean }): Promise<ChannelMembersView> {
  const viewerMayArchive = mayArchiveChannel(viewer, path)
  const [channel] = await db
    .select({ ownerUserId: privateChannel.ownerUserId, ownerHandle: profile.handle })
    .from(privateChannel)
    .leftJoin(profile, eq(profile.userId, privateChannel.ownerUserId))
    .where(eq(privateChannel.path, path))
    .limit(1)
  if (!channel) return { isPrivate: false, owner: null, members: [], removable: [], viewerMayArchive }

  const rows = await db
    .select({ userId: channelMember.userId, handle: profile.handle })
    .from(channelMember)
    .innerJoin(profile, eq(profile.userId, channelMember.userId))
    .where(eq(channelMember.path, path))
    .orderBy(asc(channelMember.addedAt))
  return {
    isPrivate: true,
    owner: channel.ownerHandle,
    members: rows.map((row) => row.handle),
    removable: rows.filter((row) => !memberRemovalRefusal(channel.ownerUserId, viewer.userId, row.userId)).map((row) => row.handle),
    viewerMayArchive,
  }
}
