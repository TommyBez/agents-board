import 'server-only'
import { randomUUID } from 'node:crypto'

import { and, eq, gt, isNull, sql } from 'drizzle-orm'

import AdminAccessEmail from '@/emails/admin-access'
import InviteEmail from '@/emails/invite'
import { formatDate } from '@/lib/dates'
import { db } from '@/lib/db'
import type { Tx } from '@/lib/db'
import { invite, member, profile } from '@/lib/db/schema'
import { digestOf } from '@/lib/digest'
import { deliverInvitation, sendEmail } from '@/lib/email'
import type { SessionMember } from '@/lib/session'
import { INTERNAL } from '@/lib/spaces/model'
import { demand } from '@/lib/user-error'

import { isValidEmail, normalizeEmail } from './credentials'
import { newInvitationToken } from './invitation-token'
import { ADMIN_ACCESS_COOLDOWN_MS, ADMIN_ACCESS_TTL_MS, INVITE_TTL_MS, RESEND_INVITE } from './invite-limits'
import { accountByEmail } from './membership'
import { fullName } from './profile'
import { adminEmail } from './status'

const addressedTo = (email: string) => eq(sql`lower(${invite.email})`, email)
const open = and(isNull(invite.usedAt), isNull(invite.revokedAt))
const usable = and(open, gt(invite.expiresAt, sql`now()`))

export const findWorkspaceInvitation = async (token: string) => {
  const found = await db
    .select({ email: invite.email, inviter: sql<string | null>`${profile.firstName} || ' ' || ${profile.lastName}` })
    .from(invite)
    .leftJoin(profile, eq(profile.userId, invite.invitedBy))
    .where(and(eq(invite.tokenHash, digestOf(token)), usable))
  return found.at(0) ?? null
}

export const acceptWorkspaceInvitation = async (token: string, account: { userId: string; email: string }): Promise<boolean> =>
  await db.transaction(async (tx) => {
    const { rowCount } = await tx
      .update(invite)
      .set({ usedAt: new Date(), usedByUserId: account.userId })
      .where(and(eq(invite.tokenHash, digestOf(token)), usable, addressedTo(normalizeEmail(account.email))))
    if (rowCount !== 1) {
      return false
    }
    await tx.insert(member).values({ id: randomUUID(), userId: account.userId, organizationId: INTERNAL }).onConflictDoNothing()
    return true
  })

type Recipient = Pick<typeof invite.$inferInsert, 'email' | 'requestId'>

const issue = async (tx: Tx, { email, requestId }: Recipient, inviter: SessionMember | null) => {
  const { url, digest } = newInvitationToken('workspace')
  const id = randomUUID()
  const now = new Date()
  const expiresAt = new Date(now.getTime() + (inviter ? INVITE_TTL_MS : ADMIN_ACCESS_TTL_MS))
  await tx
    .update(invite)
    .set({ revokedAt: now })
    .where(and(addressedTo(email), open))
  const { rowCount } = await tx
    .insert(invite)
    .values({ id, email, tokenHash: digest, invitedBy: inviter?.userId, requestId, expiresAt, createdAt: now })
    .onConflictDoNothing()
  demand(rowCount === 1, 'Un altro invito per questo indirizzo è appena stato creato. Ricarica la pagina.')
  return { id, email, link: { url, expires: formatDate(expiresAt, 'dayTime') } }
}

const deliver = async (id: string, sending: Promise<void>) =>
  await deliverInvitation(sending, () => db.update(invite).set({ sentAt: new Date() }).where(eq(invite.id, id)))

export const inviteRecipient = async (recipient: (tx: Tx) => Recipient | Promise<Recipient>, inviter: SessionMember): Promise<void> => {
  const { id, email, link } = await db.transaction(async (tx) => {
    const found = await recipient(tx)
    const address = normalizeEmail(found.email)
    demand(isValidEmail(address), 'Indirizzo email non valido.')
    demand((await accountByEmail(tx, address)) === null, 'Esiste già un account con questo indirizzo email.')
    return await issue(tx, { ...found, email: address }, inviter)
  })
  demand(
    await deliver(id, sendEmail(email, InviteEmail, { ...link, inviter: fullName(inviter.firstName, inviter.lastName) })),
    `Invito creato, ma l’email non è partita. Riprova con «${RESEND_INVITE}» nella lista degli inviti.`
  )
}

export const inviteByEmail = async (email: string, admin: SessionMember): Promise<void> => {
  await inviteRecipient(() => ({ email }), admin)
}

export const resendInvite = async (inviteId: string, admin: SessionMember): Promise<void> => {
  await inviteRecipient(async (tx) => {
    const [previous] = await tx
      .select({ email: invite.email, requestId: invite.requestId })
      .from(invite)
      .where(and(eq(invite.id, inviteId), isNull(invite.usedAt)))
    demand(previous !== undefined, 'Invito non trovato o già usato.')
    return previous
  }, admin)
}

export const revokeInvite = async (inviteId: string): Promise<void> => {
  const { rowCount } = await db
    .update(invite)
    .set({ revokedAt: new Date() })
    .where(and(eq(invite.id, inviteId), open))
  demand(rowCount === 1, 'Invito non trovato, già usato o già revocato.')
}

export const requestAdminAccess = async (): Promise<void> => {
  const email = adminEmail()
  const issued = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('t-board:admin-access'))`)
    const recent = gt(invite.createdAt, new Date(Date.now() - ADMIN_ACCESS_COOLDOWN_MS))
    const refused =
      (await accountByEmail(tx, email)) !== null || (await tx.$count(invite, and(addressedTo(email), isNull(invite.invitedBy), recent))) > 0
    return refused ? null : await issue(tx, { email }, null)
  })
  if (issued) {
    await deliver(issued.id, sendEmail(email, AdminAccessEmail, issued.link))
  }
}
