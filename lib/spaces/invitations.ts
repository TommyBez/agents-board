import 'server-only'
import { randomUUID } from 'node:crypto'

import { and, desc, eq, gt, isNotNull, or, sql } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'

import { isValidEmail, normalizeEmail } from '@/lib/accounts/credentials'
import { newInvitationToken, tokenDigest } from '@/lib/accounts/invitation-token'
import { INVITE_TTL_MS } from '@/lib/accounts/invite-limits'
import { accountByEmail } from '@/lib/accounts/membership'
import { fullName } from '@/lib/accounts/profile'
import { activeAccount } from '@/lib/accounts/status'
import { db } from '@/lib/db'
import type { Tx } from '@/lib/db'
import { invitation, member, organization, profile, user } from '@/lib/db/schema'
import { deliverInvitation } from '@/lib/email'
import type { Outcome } from '@/lib/outcome'

import { managedClientSpace } from './access'
import { spaceInviteEmail } from './emails'
import { INTERNAL } from './identity'
import type { Side } from './identity'
import { SpaceError } from './model'

const unavailable = 'L’invito non è più disponibile. Chiedi al referente un nuovo invito.'

const ofActiveSpace = and(eq(organization.id, invitation.organizationId), eq(organization.status, 'active'))
const ownAddress = eq(sql`lower(${user.email})`, invitation.email)
const usable = and(eq(invitation.status, 'pending'), gt(invitation.expiresAt, sql`now()`))

export const findSpaceInvitation = async (token: string) => {
  const records = await db
    .select({ email: invitation.email, firstName: profile.firstName, lastName: profile.lastName })
    .from(invitation)
    .innerJoin(organization, ofActiveSpace)
    .innerJoin(profile, eq(profile.userId, invitation.inviterId))
    .where(and(eq(invitation.id, tokenDigest(token)), usable))
  const record = records.at(0)
  return record === undefined ? null : { email: record.email, inviter: fullName(record.firstName, record.lastName) }
}

const spacesOf = async (tx: Tx, userId: string) => {
  const rows = await tx.select({ id: member.organizationId }).from(member).where(eq(member.userId, userId))
  return new Set(rows.map((row) => row.id))
}

export const inviteToSpace = async (
  userId: string,
  path: string,
  address: string,
  side: Side,
  canConnect: boolean
): Promise<Outcome<'not_sent'>> => {
  const email = normalizeEmail(address)
  if (!isValidEmail(email)) {
    throw new SpaceError('Controlla l’indirizzo email.')
  }
  const space = await managedClientSpace(db, userId, path)
  if (!space || space.status !== 'active') {
    throw new SpaceError('Per invitare qualcuno, attiva prima lo spazio.')
  }
  const { url, digest: id } = newInvitationToken('space')
  const expiresAt = new Date(Date.now() + INVITE_TTL_MS)
  const inviter = await db.transaction(async (tx) => {
    const activeSpaces = await tx
      .select({ contact: organization.firstContactEmail })
      .from(organization)
      .where(and(eq(organization.id, space.id), eq(organization.status, 'active')))
      .for('update')
    const active = activeSpaces.at(0)
    if (!active) {
      throw new SpaceError(unavailable)
    }
    const invited = await accountByEmail(tx, email)
    const memberships = invited && (await spacesOf(tx, invited.id))
    if (memberships?.has(space.id) === true) {
      throw new SpaceError('Questa persona fa già parte dello spazio.')
    }
    if (side === 'team' && memberships?.has(INTERNAL) !== true) {
      throw new SpaceError('Prima aggiungi questa persona a Interno.')
    }
    await tx
      .update(invitation)
      .set({ status: 'canceled' })
      .where(and(eq(invitation.organizationId, space.id), eq(invitation.email, email), eq(invitation.status, 'pending')))
    if (active.contact === email) {
      await tx.update(organization).set({ firstContactEmail: null }).where(eq(organization.id, space.id))
    }
    await tx.insert(invitation).values({ id, organizationId: space.id, email, side, canConnect, inviterId: userId, expiresAt })
    const [sender] = await tx
      .select({ firstName: profile.firstName, lastName: profile.lastName })
      .from(profile)
      .where(eq(profile.userId, userId))
    return fullName(sender.firstName, sender.lastName)
  })
  return await deliverInvitation(
    spaceInviteEmail(email, { inviter, canConnect, space: space.name, purpose: space.purpose, url, expiresAt }),
    () => db.update(invitation).set({ sentAt: new Date() }).where(eq(invitation.id, id))
  )
}

export interface SpaceInvitation {
  id: string
  name: string
  path: string
  purpose: string
  inviter: string
  canConnect: boolean
  accepted: boolean
  side: Side
  expiresAt: Date
}

const invitationsTo = async (userId: string, condition: SQL | undefined): Promise<SpaceInvitation[]> => {
  const rows = await db
    .select({
      id: invitation.id,
      name: organization.name,
      path: organization.slug,
      purpose: organization.purpose,
      firstName: profile.firstName,
      lastName: profile.lastName,
      canConnect: invitation.canConnect,
      accepted: sql<boolean>`${invitation.status} = 'accepted'`,
      side: invitation.side,
      expiresAt: invitation.expiresAt,
    })
    .from(invitation)
    .innerJoin(organization, ofActiveSpace)
    .innerJoin(profile, eq(profile.userId, invitation.inviterId))
    .innerJoin(user, ownAddress)
    .leftJoin(member, and(eq(member.userId, user.id), eq(member.organizationId, organization.id)))
    .where(and(eq(user.id, userId), activeAccount, condition))
    .orderBy(desc(invitation.createdAt))
  return rows.map(({ firstName, lastName, ...row }) => ({ ...row, inviter: fullName(firstName, lastName) }))
}

export const pendingInvitations = async (userId: string): Promise<SpaceInvitation[]> =>
  await invitationsTo(userId, and(usable, isNotNull(invitation.sentAt)))

export const invitationFor = async (token: string, userId: string): Promise<SpaceInvitation | null> => {
  const alreadyAccepted = and(eq(invitation.status, 'accepted'), eq(invitation.acceptedBy, userId), isNotNull(member.id))
  const [found] = await invitationsTo(userId, and(eq(invitation.id, tokenDigest(token)), or(usable, alreadyAccepted)))
  return found ?? null
}

export const acceptInvitation = async (userId: string, id: string): Promise<string> =>
  await db.transaction(async (tx) => {
    const matches = await tx
      .select({
        usable: sql<boolean>`${usable}`,
        status: invitation.status,
        acceptedBy: invitation.acceptedBy,
        side: invitation.side,
        canConnect: invitation.canConnect,
        space: { id: organization.id, path: organization.slug, lead: organization.clientLeadId },
      })
      .from(invitation)
      .innerJoin(organization, ofActiveSpace)
      .innerJoin(user, ownAddress)
      .where(and(eq(invitation.id, id), eq(user.id, userId), activeAccount))
      .for('update')
    const match = matches.at(0)
    if (!match) {
      throw new SpaceError(unavailable)
    }
    const { space, side, canConnect } = match
    const spaces = await spacesOf(tx, userId)
    if (match.status === 'accepted' && match.acceptedBy === userId && spaces.has(space.id)) {
      return space.path
    }
    if (!match.usable || (side === 'team' && !spaces.has(INTERNAL))) {
      throw new SpaceError(unavailable)
    }
    const joined = await tx
      .insert(member)
      .values({ id: randomUUID(), organizationId: space.id, userId, side, canConnect })
      .onConflictDoNothing()
      .returning({ id: member.id })
    if (joined.length === 0) {
      throw new SpaceError(unavailable)
    }
    await tx.update(invitation).set({ status: 'accepted', acceptedBy: userId }).where(eq(invitation.id, id))
    if (side === 'client' && space.lead === null) {
      await tx.update(organization).set({ clientLeadId: userId }).where(eq(organization.id, space.id))
    }
    return space.path
  })
