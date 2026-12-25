import 'server-only'
import { randomUUID } from 'node:crypto'

import { and, desc, eq, getTableColumns, gt, isNotNull, or, sql } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'

import SpaceInviteEmail from '@/emails/space-invite'
import { isValidEmail, normalizeEmail } from '@/lib/accounts/credentials'
import { newInvitationToken } from '@/lib/accounts/invitation-token'
import { INVITE_TTL_MS } from '@/lib/accounts/invite-limits'
import { personName } from '@/lib/accounts/membership'
import { fullName } from '@/lib/accounts/profile'
import { activeAccount } from '@/lib/accounts/status'
import { formatDate } from '@/lib/dates'
import { db } from '@/lib/db'
import type { Tx } from '@/lib/db'
import { invitation, member, organization, profile, user } from '@/lib/db/schema'
import type { invite } from '@/lib/db/schema'
import { digestOf } from '@/lib/digest'
import { sendEmail } from '@/lib/email'
import type { SessionMember } from '@/lib/session'
import { demand } from '@/lib/user-error'

import { managedSpace } from './access'
import { INTERNAL } from './model'
import type { Side } from './model'

const unavailable = 'L’invito non è più disponibile. Chiedi al referente un nuovo invito.'

const ofActiveSpace = and(eq(organization.id, invitation.organizationId), eq(organization.status, 'active'))
const ownAddress = eq(sql`lower(${user.email})`, invitation.email)
const usable = and(eq(invitation.status, 'pending'), gt(invitation.expiresAt, sql`now()`))

export const findSpaceInvitation = async (token: string) => {
  const found = await db
    .select({ email: invitation.email, inviter: personName })
    .from(invitation)
    .innerJoin(organization, ofActiveSpace)
    .innerJoin(profile, eq(profile.userId, invitation.inviterId))
    .where(and(eq(invitation.id, digestOf(token)), usable))
  return found.at(0) ?? null
}

const spacesOf = async (tx: Tx, person: SQL) => {
  const rows = await tx.select({ id: member.organizationId }).from(member).innerJoin(user, eq(user.id, member.userId)).where(person)
  return new Set(rows.map((row) => row.id))
}

export const deliverInvitation = async (table: typeof invite | typeof invitation, id: string, sending: Promise<void>) => {
  try {
    await sending
    await db.update(table).set({ sentAt: new Date() }).where(eq(table.id, id))
    return true
  } catch (error) {
    console.error('[t-board] invitation email failed:', error instanceof Error ? error.message : error)
    return false
  }
}

export const cancelInvitations = async (tx: Tx, spaceId: string, which?: SQL) => {
  await tx
    .update(invitation)
    .set({ status: 'canceled' })
    .where(and(eq(invitation.organizationId, spaceId), eq(invitation.status, 'pending'), which))
}

export const inviteToSpace = async (me: SessionMember, path: string, address: string, side: Side, canConnect: boolean) => {
  const email = normalizeEmail(address)
  demand(isValidEmail(email), 'Controlla l’indirizzo email.')
  const space = await managedSpace(me.userId, path)
  demand(space && space.status === 'active', 'Per invitare qualcuno, attiva prima lo spazio.')
  const { url, digest: id } = newInvitationToken('space')
  const expiresAt = new Date(Date.now() + INVITE_TTL_MS)
  await db.transaction(async (tx) => {
    const { rowCount } = await tx
      .update(organization)
      .set({ firstContactEmail: sql`nullif(${organization.firstContactEmail}, ${email})` })
      .where(and(eq(organization.id, space.id), eq(organization.status, 'active')))
    demand(rowCount === 1, unavailable)
    const spaces = await spacesOf(tx, eq(sql`lower(${user.email})`, email))
    demand(!spaces.has(space.id), 'Questa persona fa già parte dello spazio.')
    demand(side !== 'team' || spaces.has(INTERNAL), 'Prima aggiungi questa persona a Interno.')
    await cancelInvitations(tx, space.id, eq(invitation.email, email))
    await tx.insert(invitation).values({ id, organizationId: space.id, email, side, canConnect, inviterId: me.userId, expiresAt })
  })
  const expires = formatDate(expiresAt, 'dayTime')
  return await deliverInvitation(
    invitation,
    id,
    sendEmail(email, SpaceInviteEmail, { inviter: fullName(me), canConnect, space: space.name, purpose: space.purpose, url, expires })
  )
}

const invitationsTo = async (userId: string, condition: SQL | undefined) =>
  await db
    .select({
      ...getTableColumns(invitation),
      name: organization.name,
      path: organization.slug,
      purpose: organization.purpose,
      inviter: personName,
    })
    .from(invitation)
    .innerJoin(organization, ofActiveSpace)
    .innerJoin(profile, eq(profile.userId, invitation.inviterId))
    .innerJoin(user, ownAddress)
    .leftJoin(member, and(eq(member.userId, user.id), eq(member.organizationId, organization.id)))
    .where(and(eq(user.id, userId), activeAccount, condition))
    .orderBy(desc(invitation.createdAt))

export type SpaceInvitation = Awaited<ReturnType<typeof invitationsTo>>[number]

export const pendingInvitations = async (userId: string) => await invitationsTo(userId, and(usable, isNotNull(invitation.sentAt)))

export const invitationFor = async (token: string, userId: string) => {
  const alreadyAccepted = and(eq(invitation.status, 'accepted'), eq(invitation.acceptedBy, userId), isNotNull(member.id))
  const found = await invitationsTo(userId, and(eq(invitation.id, digestOf(token)), or(usable, alreadyAccepted)))
  return found.at(0) ?? null
}

export const acceptInvitation = async (userId: string, id: string): Promise<string> =>
  await db.transaction(async (tx) => {
    const [match] = await tx
      .select({ usable: sql<boolean>`${usable}`, invite: invitation, space: organization })
      .from(invitation)
      .innerJoin(organization, ofActiveSpace)
      .innerJoin(user, ownAddress)
      .where(and(eq(invitation.id, id), eq(user.id, userId), activeAccount))
      .for('update')
    demand(match !== undefined, unavailable)
    const { space, invite } = match
    const { side, canConnect } = invite
    const spaces = await spacesOf(tx, eq(user.id, userId))
    if (invite.status === 'accepted' && invite.acceptedBy === userId && spaces.has(space.id)) {
      return space.slug
    }
    demand(match.usable && !spaces.has(space.id) && (side !== 'team' || spaces.has(INTERNAL)), unavailable)
    await tx.insert(member).values({ id: randomUUID(), organizationId: space.id, userId, side, canConnect })
    await tx.update(invitation).set({ status: 'accepted', acceptedBy: userId }).where(eq(invitation.id, id))
    if (side === 'client' && space.clientLeadId === null) {
      await tx.update(organization).set({ clientLeadId: userId }).where(eq(organization.id, space.id))
    }
    return space.slug
  })
