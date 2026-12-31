import 'server-only'
import { randomUUID } from 'node:crypto'

import { aliasedTable, and, desc, eq, exists, gt, inArray, isNotNull, isNull, ne, sql } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import { cache } from 'react'
import { z } from 'zod'

import { isValidEmail, normalizeEmail } from '@/lib/accounts/credentials'
import { adminAccessEmail } from '@/lib/accounts/emails'
import { newInvitationToken, tokenDigest } from '@/lib/accounts/invitation-token'
import { ADMIN_ACCESS_COOLDOWN_MS, ADMIN_ACCESS_TTL_MS, INVITE_TTL_MS } from '@/lib/accounts/invite-limits'
import { accountByEmail } from '@/lib/accounts/membership'
import type { PersonName } from '@/lib/accounts/profile'
import { activeAccount, adminEmail } from '@/lib/accounts/status'
import { publicChannels } from '@/lib/channels/visibility'
import { db } from '@/lib/db'
import type { Tx } from '@/lib/db'
import type { Database } from '@/lib/db/database'
import { invitation, inviteRequest, member, organization, profile, user } from '@/lib/db/schema'
import { sendEmail } from '@/lib/email'
import type { EmailMessage } from '@/lib/email'

import { managedSpace } from './access'
import { invitationEmail } from './emails'
import { INTERNAL, isShared, SIDES } from './identity'
import type { Side } from './identity'
import { SpaceError, spaceTitle } from './model'
import type { Space } from './model'

type InvitationState = 'open' | 'accepted' | 'paused' | 'replaced' | 'ended'

export interface Invitation {
  id: string
  email: string
  space: Pick<Space, 'id' | 'name' | 'path' | 'purpose'>
  side: Side
  manager: boolean
  canConnect: boolean
  inviter: PersonName | null
  expiresAt: Date
  state: InvitationState
}

export const UNKNOWN_INVITATION = 'Invitation not found. Open the link in the latest email.'

const newer = aliasedTable(invitation, 'newer')
const waiting = and(eq(invitation.status, 'pending'), gt(invitation.expiresAt, sql`now()`))
const open = and(waiting, eq(organization.status, 'active'))
const replacement = db
  .select({ id: newer.id })
  .from(newer)
  .where(
    and(
      eq(newer.organizationId, invitation.organizationId),
      eq(newer.email, invitation.email),
      ne(newer.status, 'canceled'),
      gt(newer.createdAt, invitation.createdAt)
    )
  )
const addressedTo = (userId: string) =>
  inArray(
    invitation.email,
    db
      .select({ email: sql`lower(${user.email})` })
      .from(user)
      .where(and(eq(user.id, userId), activeAccount))
  )
const joined = and(eq(invitation.status, 'accepted'), isNotNull(member.id))
const state = sql<InvitationState>`case
  when ${open} then 'open'
  when ${waiting} or (${joined} and ${organization.status} = 'paused') then 'paused'
  when ${joined} then 'accepted'
  when ${exists(replacement)} then 'replaced'
  else 'ended' end`

const invitations = async (reader: Database, condition: SQL | undefined): Promise<Invitation[]> =>
  await reader
    .select({
      id: invitation.id,
      email: invitation.email,
      space: { id: organization.id, name: organization.name, path: organization.slug, purpose: organization.purpose },
      side: invitation.side,
      manager: sql<boolean>`${invitation.role} = 'owner'`,
      canConnect: invitation.canConnect,
      inviter: { firstName: profile.firstName, lastName: profile.lastName },
      expiresAt: invitation.expiresAt,
      state,
    })
    .from(invitation)
    .innerJoin(organization, eq(organization.id, invitation.organizationId))
    .leftJoin(profile, eq(profile.userId, invitation.inviterId))
    .leftJoin(member, and(eq(member.userId, invitation.acceptedBy), eq(member.organizationId, invitation.organizationId)))
    .where(condition)
    .orderBy(desc(invitation.createdAt))

export const findInvitation = async (token: string): Promise<Invitation | null> => {
  const [found] = await invitations(db, eq(invitation.id, tokenDigest(token)))
  return found ?? null
}

export const isInvited = async (token: string, email: string): Promise<boolean> => {
  const found = await findInvitation(token)
  return found?.state === 'open' && found.email === normalizeEmail(email)
}

export const pendingInvitations = cache(
  async (userId: string): Promise<Invitation[]> => await invitations(db, and(addressedTo(userId), open, isNotNull(invitation.sentAt)))
)

export const invitationProblem = ({ state: current, space, inviter }: Invitation): string | null => {
  if (current === 'open' || current === 'accepted') {
    return null
  }
  if (current === 'replaced') {
    return 'There is a newer invitation. Open the latest email.'
  }
  const name = spaceTitle(space)
  if (current === 'paused') {
    return `${name} is suspended.`
  }
  return inviter
    ? `The invitation to ${name} is no longer valid. Ask ${inviter.firstName} to send another one.`
    : 'The sign-in link is no longer valid. Ask for another one.'
}

export const invitationDraft = z.object({
  space: z.string(),
  email: z.string(),
  side: z.enum(SIDES).optional(),
  canConnect: z.boolean(),
  request: z.string().optional(),
})
export type InvitationDraft = z.infer<typeof invitationDraft>

const pendingRequest = async (reader: Database, requestId: string, lock: boolean) => {
  const query = reader
    .select({ email: inviteRequest.email })
    .from(inviteRequest)
    .where(and(eq(inviteRequest.id, requestId), eq(inviteRequest.status, 'pending')))
  const [found] = lock ? await query.for('update') : await query
  if (found === undefined) {
    throw new SpaceError('Request not found or already handled.')
  }
  return normalizeEmail(found.email)
}

const addressed = async (reader: Database, userId: string, draft: InvitationDraft, lock = false) => {
  const email = normalizeEmail(draft.email)
  if (!isValidEmail(email)) {
    throw new SpaceError('Check the email address.')
  }
  const space = await managedSpace(reader, userId, draft.space)
  if (space?.status !== 'active') {
    throw new SpaceError('To invite someone, activate the space first.')
  }
  const side = isShared(space) ? draft.side : 'team'
  if (side === undefined) {
    throw new SpaceError('Choose whether the person joins as Team or as Client.')
  }
  if (draft.request !== undefined && (await pendingRequest(reader, draft.request, lock)) !== email) {
    throw new SpaceError('The email address does not match the invitation request.')
  }
  const account = await accountByEmail(reader, email)
  if (account?.suspended === true) {
    throw new SpaceError('This person is suspended from T-Board.')
  }
  if (account && (await belongsTo(reader, account.id, space.id))) {
    throw new SpaceError('This person is already part of the space.')
  }
  return { space, email, side }
}

const belongsTo = async (reader: Database, userId: string, spaceId: string): Promise<boolean> =>
  (await reader.$count(member, and(eq(member.userId, userId), eq(member.organizationId, spaceId)))) > 0

export const reviewInvitation = async (userId: string, draft: InvitationDraft) => {
  const { space, email, side } = await addressed(db, userId, draft)
  return { space, email, side, channels: await publicChannels(db, space.id) }
}

type Issue = Pick<typeof invitation.$inferInsert, 'organizationId' | 'email' | 'role' | 'side' | 'canConnect' | 'inviterId' | 'requestId'>

const issue = async (tx: Tx, values: Issue, lifetime: number) => {
  const { url, digest: id } = newInvitationToken()
  const expiresAt = new Date(Date.now() + lifetime)
  await cancel(tx, values.organizationId, eq(invitation.email, values.email))
  await tx.insert(invitation).values({ ...values, id, expiresAt })
  return { id, url, expiresAt }
}

const cancel = async (tx: Database, spaceId: string, which?: SQL) =>
  await tx
    .update(invitation)
    .set({ status: 'canceled' })
    .where(and(eq(invitation.organizationId, spaceId), eq(invitation.status, 'pending'), which))
    .returning({ id: invitation.id })

const recordSent = async (id: string) => {
  await db.transaction(async (tx) => {
    const [sent] = await tx
      .update(invitation)
      .set({ sentAt: new Date() })
      .where(eq(invitation.id, id))
      .returning({ request: invitation.requestId })
    if (sent.request !== null) {
      await tx
        .update(inviteRequest)
        .set({ status: 'approved' })
        .where(and(eq(inviteRequest.id, sent.request), eq(inviteRequest.status, 'pending')))
    }
  })
}

const deliver = async (id: string, message: EmailMessage): Promise<boolean> => {
  try {
    await sendEmail(message)
    await recordSent(id)
    return true
  } catch (error) {
    console.error('[t-board] invitation email failed:', error instanceof Error ? error.message : error)
    return false
  }
}

export interface SentInvitation {
  delivered: boolean
  email: string
  space: string
}

const deliverInvitation = async (userId: string, draft: InvitationDraft, carriedRequestId?: string): Promise<SentInvitation> => {
  const {
    id,
    message,
    space: destination,
  } = await db.transaction(async (tx) => {
    await tx.select({ id: organization.id }).from(organization).where(eq(organization.slug, draft.space)).for('update')
    const { space, email, side } = await addressed(tx, userId, draft, true)
    const requestId = draft.request ?? carriedRequestId
    const issued = await issue(
      tx,
      { organizationId: space.id, email, side, canConnect: draft.canConnect, inviterId: userId, requestId },
      INVITE_TTL_MS
    )
    const [inviter] = await tx
      .select({ firstName: profile.firstName, lastName: profile.lastName })
      .from(profile)
      .where(eq(profile.userId, userId))
    return { id: issued.id, space, message: invitationEmail(email, { space, side, inviter, ...issued }) }
  })
  return { delivered: await deliver(id, message), email: message.to, space: spaceTitle(destination) }
}

export const sendInvitation = async (userId: string, draft: InvitationDraft): Promise<SentInvitation> =>
  await deliverInvitation(userId, draft)

const ofManagedSpace = async (userId: string, path: string, id: string) => {
  const space = await managedSpace(db, userId, path)
  const [found] = space
    ? await db
        .select()
        .from(invitation)
        .where(and(eq(invitation.id, id), eq(invitation.organizationId, space.id)))
    : []
  if (found === undefined) {
    throw new SpaceError('Invitation not found.')
  }
  return found
}

const carriedRequest = async (requestId: string | null, email: string): Promise<string | undefined> => {
  if (requestId === null) {
    return undefined
  }
  const [found] = await db
    .select({ id: inviteRequest.id, email: inviteRequest.email, status: inviteRequest.status })
    .from(inviteRequest)
    .where(eq(inviteRequest.id, requestId))
  if (found === undefined || found.status === 'rejected' || normalizeEmail(found.email) !== normalizeEmail(email)) {
    return undefined
  }
  return found.id
}

export const resendInvitation = async (userId: string, path: string, id: string): Promise<SentInvitation> => {
  const { email, side, canConnect, requestId } = await ofManagedSpace(userId, path, id)
  return await deliverInvitation(userId, { space: path, email, side, canConnect }, await carriedRequest(requestId, email))
}

export const revokeInvitation = async (userId: string, path: string, id: string): Promise<void> => {
  const { organizationId } = await ofManagedSpace(userId, path, id)
  const revoked = await cancel(db, organizationId, eq(invitation.id, id))
  if (revoked.length === 0) {
    throw new SpaceError('The invitation is no longer pending. Refresh the page.')
  }
}

export const cancelInvitations = async (tx: Tx, spaceId: string): Promise<void> => {
  await cancel(tx, spaceId)
}

export const spaceInvitations = async (spaceId: string) => {
  const latest = await db
    .selectDistinctOn([invitation.email], {
      id: invitation.id,
      email: invitation.email,
      side: invitation.side,
      status: invitation.status,
      sentAt: invitation.sentAt,
      expiresAt: invitation.expiresAt,
      createdAt: invitation.createdAt,
    })
    .from(invitation)
    .where(and(eq(invitation.organizationId, spaceId), isNotNull(invitation.inviterId)))
    .orderBy(invitation.email, desc(invitation.createdAt))
  return latest.toSorted((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
}

export const requestAdminAccess = async (): Promise<void> => {
  const email = adminEmail()
  const issued = await db.transaction(async (tx) => {
    await tx.select({ id: organization.id }).from(organization).where(eq(organization.id, INTERNAL)).for('update')
    const account = await accountByEmail(tx, email)
    if (account && (await belongsTo(tx, account.id, INTERNAL))) {
      return null
    }
    const recent = await tx.$count(
      invitation,
      and(
        eq(invitation.email, email),
        isNull(invitation.inviterId),
        gt(invitation.createdAt, new Date(Date.now() - ADMIN_ACCESS_COOLDOWN_MS))
      )
    )
    return recent > 0 ? null : await issue(tx, { organizationId: INTERNAL, email, side: 'team', role: 'owner' }, ADMIN_ACCESS_TTL_MS)
  })
  if (issued) {
    await deliver(issued.id, adminAccessEmail(email, issued.url, issued.expiresAt))
  }
}

export const acceptInvitation = async (userId: string, id: string): Promise<{ space: string; joined: boolean }> =>
  await db.transaction(async (tx) => {
    const [own] = await tx
      .select({ role: invitation.role, lead: organization.clientLeadId })
      .from(invitation)
      .innerJoin(organization, eq(organization.id, invitation.organizationId))
      .where(and(eq(invitation.id, id), addressedTo(userId)))
      .for('update')
    const [found] = own === undefined ? [] : await invitations(tx, eq(invitation.id, id))
    if (found === undefined) {
      throw new SpaceError(UNKNOWN_INVITATION)
    }
    const problem = invitationProblem(found)
    if (problem !== null) {
      throw new SpaceError(problem)
    }
    const { space, side, canConnect } = found
    const isNew = found.state === 'open'
    if (isNew) {
      await tx.insert(member).values({ id: randomUUID(), organizationId: space.id, userId, role: own.role, side, canConnect })
      await tx.update(invitation).set({ status: 'accepted', acceptedBy: userId }).where(eq(invitation.id, id))
      if (side === 'client' && own.lead === null) {
        await tx.update(organization).set({ clientLeadId: userId }).where(eq(organization.id, space.id))
      }
    }
    return { space: space.path, joined: isNew }
  })
