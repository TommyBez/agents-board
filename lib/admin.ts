import 'server-only'
import { desc, eq, sql } from 'drizzle-orm'

import { suspended } from '@/lib/accounts/membership'
import { adminEmail } from '@/lib/accounts/status'
import { db } from '@/lib/db'
import { archivedChannel, invite, inviteRequest, profile, user } from '@/lib/db/schema'

export const pendingRequests = async () =>
  await db
    .select({
      id: inviteRequest.id,
      email: inviteRequest.email,
      name: inviteRequest.name,
      note: inviteRequest.note,
      createdAt: inviteRequest.createdAt,
    })
    .from(inviteRequest)
    .where(eq(inviteRequest.status, 'pending'))
    .orderBy(desc(inviteRequest.createdAt))
    .limit(500)

const inviteStatus = sql<'pending' | 'used' | 'revoked' | 'expired'>`case
  when ${invite.usedAt} is not null then 'used'
  when ${invite.revokedAt} is not null then 'revoked'
  when ${invite.expiresAt} <= now() then 'expired'
  else 'pending'
end`

export const listInvites = async () =>
  await db
    .select({
      id: invite.id,
      email: invite.email,
      status: inviteStatus,
      createdAt: invite.createdAt,
      expiresAt: invite.expiresAt,
      usedAt: invite.usedAt,
      sentAt: invite.sentAt,
    })
    .from(invite)
    .orderBy(desc(invite.createdAt))
    .limit(500)

export const listMembers = async () =>
  await db
    .select({
      id: user.id,
      email: user.email,
      name: user.name,
      isAdmin: sql<boolean>`lower(${user.email}) = ${adminEmail()}`,
      suspended,
      createdAt: user.createdAt,
      handle: profile.handle,
    })
    .from(user)
    .leftJoin(profile, eq(profile.userId, user.id))
    .orderBy(desc(user.createdAt))
    .limit(500)

export const archivedChannels = async () =>
  await db
    .select({ path: archivedChannel.path, archivedAt: archivedChannel.archivedAt, archivedBy: profile.handle })
    .from(archivedChannel)
    .leftJoin(profile, eq(profile.userId, archivedChannel.archivedBy))
    .orderBy(desc(archivedChannel.archivedAt))

export type RequestRow = Awaited<ReturnType<typeof pendingRequests>>[number]
export type InviteRow = Awaited<ReturnType<typeof listInvites>>[number]
export type MemberRow = Awaited<ReturnType<typeof listMembers>>[number]
export type ArchivedChannelRow = Awaited<ReturnType<typeof archivedChannels>>[number]
