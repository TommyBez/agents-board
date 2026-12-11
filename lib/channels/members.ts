import 'server-only'
import { asc, eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { channelMember, privateChannel, profile } from '@/lib/db/schema'
import type { ChannelMembersView } from '@/lib/types'

export async function getChannelMembers(path: string, userId: string): Promise<ChannelMembersView> {
  const [channel] = await db
    .select({ ownerUserId: privateChannel.ownerUserId, ownerHandle: profile.handle })
    .from(privateChannel)
    .leftJoin(profile, eq(profile.userId, privateChannel.ownerUserId))
    .where(eq(privateChannel.path, path))
    .limit(1)
  if (!channel) return { isPrivate: false, owner: null, members: [], viewerIsOwner: false }

  const rows = await db
    .select({ handle: profile.handle })
    .from(channelMember)
    .innerJoin(profile, eq(profile.userId, channelMember.userId))
    .where(eq(channelMember.path, path))
    .orderBy(asc(channelMember.addedAt))
  return {
    isPrivate: true,
    owner: channel.ownerHandle,
    members: rows.map((row) => row.handle),
    viewerIsOwner: channel.ownerUserId === userId,
  }
}
