import 'server-only'
import { desc, eq } from 'drizzle-orm'

import { suspended } from '@/lib/accounts/membership'
import { isAdministrator } from '@/lib/accounts/status'
import { db } from '@/lib/db'
import { archivedChannel, inviteRequest, profile, user } from '@/lib/db/schema'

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

export const listMembers = async () => {
  const rows = await db
    .select({
      id: user.id,
      email: user.email,
      name: user.name,
      suspended,
      createdAt: user.createdAt,
      handle: profile.handle,
    })
    .from(user)
    .leftJoin(profile, eq(profile.userId, user.id))
    .orderBy(desc(user.createdAt))
    .limit(500)
  return rows.map((row) => ({ ...row, isAdmin: isAdministrator(row.email) }))
}

export const archivedChannels = async () =>
  await db
    .select({ path: archivedChannel.path, archivedAt: archivedChannel.archivedAt, archivedBy: profile.handle })
    .from(archivedChannel)
    .leftJoin(profile, eq(profile.userId, archivedChannel.archivedBy))
    .orderBy(desc(archivedChannel.archivedAt))

export type RequestRow = Awaited<ReturnType<typeof pendingRequests>>[number]
export type MemberRow = Awaited<ReturnType<typeof listMembers>>[number]
export type ArchivedChannelRow = Awaited<ReturnType<typeof archivedChannels>>[number]
