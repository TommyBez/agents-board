import 'server-only'
import { desc, eq } from 'drizzle-orm'
import { accountSuspended } from '@/lib/accounts/membership'
import { isAdministrator } from '@/lib/admin'
import { db } from '@/lib/db'
import { archivedChannel, invite, inviteRequest, profile, user } from '@/lib/db/schema'

export function pendingRequests() {
  return db
    .select({ id: inviteRequest.id, email: inviteRequest.email, name: inviteRequest.name, note: inviteRequest.note, createdAt: inviteRequest.createdAt })
    .from(inviteRequest)
    .where(eq(inviteRequest.status, 'pending'))
    .orderBy(desc(inviteRequest.createdAt))
    .limit(500)
}

function inviteStatus(row: { usedAt: Date | null; revokedAt: Date | null; expiresAt: Date }): 'pending' | 'used' | 'revoked' | 'expired' {
  if (row.usedAt) return 'used'
  if (row.revokedAt) return 'revoked'
  if (row.expiresAt.getTime() <= Date.now()) return 'expired'
  return 'pending'
}

export async function listInvites() {
  const rows = await db
    .select({
      id: invite.id,
      email: invite.email,
      createdAt: invite.createdAt,
      expiresAt: invite.expiresAt,
      usedAt: invite.usedAt,
      revokedAt: invite.revokedAt,
      sentAt: invite.sentAt,
    })
    .from(invite)
    .orderBy(desc(invite.createdAt))
    .limit(500)
  return rows.map((row) => {
    const { revokedAt: _, ...fields } = row
    return { ...fields, status: inviteStatus(row) }
  })
}

export async function listMembers() {
  const rows = await db
    .select({
      id: user.id,
      email: user.email,
      name: user.name,
      banned: accountSuspended,
      emailVerified: user.emailVerified,
      createdAt: user.createdAt,
      handle: profile.handle,
    })
    .from(user)
    .leftJoin(profile, eq(profile.userId, user.id))
    .orderBy(desc(user.createdAt))
    .limit(500)
  return rows.map((row) => ({ ...row, isAdmin: isAdministrator(row) }))
}

export function archivedChannels() {
  return db
    .select({ path: archivedChannel.path, archivedAt: archivedChannel.archivedAt, archivedBy: profile.handle })
    .from(archivedChannel)
    .leftJoin(profile, eq(profile.userId, archivedChannel.archivedBy))
    .orderBy(desc(archivedChannel.archivedAt))
}

export type RequestRow = Awaited<ReturnType<typeof pendingRequests>>[number]
export type InviteRow = Awaited<ReturnType<typeof listInvites>>[number]
export type MemberRow = Awaited<ReturnType<typeof listMembers>>[number]
export type ArchivedChannelRow = Awaited<ReturnType<typeof archivedChannels>>[number]
