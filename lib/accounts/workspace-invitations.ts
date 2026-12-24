import 'server-only'
import { randomUUID } from 'node:crypto'

import { and, eq, gt, isNull, sql } from 'drizzle-orm'

import { db } from '@/lib/db'
import type { Tx } from '@/lib/db'
import { invite, member, profile } from '@/lib/db/schema'
import { deliverInvitation } from '@/lib/email'
import type { Outcome } from '@/lib/outcome'
import { INTERNAL } from '@/lib/spaces/identity'

import { isValidEmail, normalizeEmail } from './credentials'
import { adminAccessEmail, inviteEmail } from './emails'
import { newInvitationToken, tokenDigest } from './invitation-token'
import { ADMIN_ACCESS_COOLDOWN_MS, ADMIN_ACCESS_TTL_MS, INVITE_TTL_MS } from './invite-limits'
import { accountByEmail } from './membership'
import { fullName } from './profile'
import { adminEmail, isAdministrator } from './status'

export type InviteFailure = 'invalid_email' | 'account_exists' | 'unavailable' | 'concurrent_invite' | 'not_sent'

const addressedTo = (email: string) => eq(sql`lower(${invite.email})`, email)
const open = and(isNull(invite.usedAt), isNull(invite.revokedAt))
const usable = and(open, gt(invite.expiresAt, sql`now()`))

export const findWorkspaceInvitation = async (token: string) => {
  const [row] = await db
    .select({ email: invite.email, firstName: profile.firstName, lastName: profile.lastName })
    .from(invite)
    .leftJoin(profile, eq(profile.userId, invite.invitedBy))
    .where(and(eq(invite.tokenHash, tokenDigest(token)), usable))
    .limit(1)
  if (row === undefined) {
    return null
  }
  return { email: row.email, inviter: row.firstName !== null && row.lastName !== null ? fullName(row.firstName, row.lastName) : null }
}

export const acceptWorkspaceInvitation = async (token: string, account: { userId: string; email: string }): Promise<boolean> =>
  await db.transaction(async (tx) => {
    const accepted = await tx
      .update(invite)
      .set({ usedAt: new Date(), usedByUserId: account.userId })
      .where(and(eq(invite.tokenHash, tokenDigest(token)), usable, addressedTo(normalizeEmail(account.email))))
      .returning({ id: invite.id })
    if (!accepted.length) {
      return false
    }
    const role = isAdministrator(account.email) ? 'owner' : 'member'
    await tx.insert(member).values({ id: randomUUID(), userId: account.userId, organizationId: INTERNAL, role }).onConflictDoNothing()
    return true
  })

class InviteRefusedError extends Error {
  readonly reason: InviteFailure

  constructor(reason: InviteFailure) {
    super(reason)
    this.name = 'InviteRefusedError'
    this.reason = reason
  }
}

interface Issue {
  email: string
  invitedBy: string | null
  requestId?: string | null
}

const issue = async (tx: Tx, { email, invitedBy, requestId }: Issue) => {
  const { url, digest } = newInvitationToken('workspace')
  const id = randomUUID()
  const now = new Date()
  const expiresAt = new Date(now.getTime() + (invitedBy === null ? ADMIN_ACCESS_TTL_MS : INVITE_TTL_MS))
  await tx
    .update(invite)
    .set({ revokedAt: now })
    .where(and(addressedTo(email), open))
  const [created] = await tx
    .insert(invite)
    .values({ id, email, tokenHash: digest, invitedBy, requestId, expiresAt, createdAt: now })
    .onConflictDoNothing()
    .returning({ id: invite.id })
  if (created === undefined) {
    throw new InviteRefusedError('concurrent_invite')
  }
  const [sender] =
    invitedBy === null
      ? []
      : await tx
          .select({ firstName: profile.firstName, lastName: profile.lastName })
          .from(profile)
          .where(eq(profile.userId, invitedBy))
          .limit(1)
  return { id, email, url, expiresAt, inviter: sender === undefined ? undefined : fullName(sender.firstName, sender.lastName) }
}

const deliver = async ({ id, email, url, expiresAt, inviter }: Awaited<ReturnType<typeof issue>>, template: typeof inviteEmail) =>
  await deliverInvitation(template(email, url, expiresAt, inviter), () =>
    db.update(invite).set({ sentAt: new Date() }).where(eq(invite.id, id))
  )

interface Recipient {
  email: string
  requestId?: string | null
}

export const inviteRecipient = async (
  recipient: (tx: Tx) => Recipient | Promise<Recipient | undefined>,
  invitedBy: string
): Promise<Outcome<InviteFailure>> => {
  try {
    const issued = await db.transaction(async (tx) => {
      const found = await recipient(tx)
      if (!found) {
        throw new InviteRefusedError('unavailable')
      }
      const email = normalizeEmail(found.email)
      if (!isValidEmail(email)) {
        throw new InviteRefusedError('invalid_email')
      }
      if ((await accountByEmail(tx, email)) !== null) {
        throw new InviteRefusedError('account_exists')
      }
      return await issue(tx, { ...found, email, invitedBy })
    })
    return await deliver(issued, inviteEmail)
  } catch (error) {
    if (error instanceof InviteRefusedError) {
      return { ok: false, reason: error.reason }
    }
    throw error
  }
}

export const inviteByEmail = async (email: string, adminUserId: string): Promise<Outcome<InviteFailure>> =>
  await inviteRecipient(() => ({ email }), adminUserId)

export const resendInvite = async (inviteId: string, adminUserId: string): Promise<Outcome<InviteFailure>> =>
  await inviteRecipient(async (tx) => {
    const [previous] = await tx
      .select({ email: invite.email, requestId: invite.requestId })
      .from(invite)
      .where(and(eq(invite.id, inviteId), isNull(invite.usedAt)))
      .limit(1)
    return previous
  }, adminUserId)

export const revokeInvite = async (inviteId: string): Promise<boolean> => {
  const [revoked] = await db
    .update(invite)
    .set({ revokedAt: new Date() })
    .where(and(eq(invite.id, inviteId), open))
    .returning({ id: invite.id })
  return revoked !== undefined
}

export const requestAdminAccess = async (): Promise<void> => {
  const email = adminEmail()
  const issued = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('t-board:admin-access'))`)
    if ((await accountByEmail(tx, email)) !== null) {
      return null
    }
    const [recent] = await tx
      .select({ id: invite.id })
      .from(invite)
      .where(and(addressedTo(email), isNull(invite.invitedBy), gt(invite.createdAt, new Date(Date.now() - ADMIN_ACCESS_COOLDOWN_MS))))
      .limit(1)
    if (recent !== undefined) {
      return null
    }
    return await issue(tx, { email, invitedBy: null })
  })
  if (issued) {
    await deliver(issued, adminAccessEmail)
  }
}
