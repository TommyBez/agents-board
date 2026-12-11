import 'server-only'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { and, desc, eq, gt, isNull, ne, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { account, channelMember, invite, inviteRequest, mcpAgentIdentity, profile, session, user, type InviteRequestStatus } from '@/lib/db/schema'
import { cancelAgentSchedules } from '@/lib/mcp/revocation'
import { APP_URL } from '@/lib/app-url'
import { ADMIN_EMAIL } from '@/lib/admin'
import { adminAccessEmail, inviteEmail, inviteRequestNotice, sendEmail } from '@/lib/email'

export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000
/** The administrator's access link is short-lived: it sets the password of the most powerful account. */
export const ADMIN_ACCESS_TTL_MS = 60 * 60 * 1000
/** At most one administrator access email in this window, however often the public page is used. */
const ADMIN_ACCESS_COOLDOWN_MS = 5 * 60 * 1000
const MAX_NAME = 120
const MAX_NOTE = 1_000

/** `refresh`: the action changed something even though it reports an error (e.g. invite made, email not sent). */
export type InviteResult = { ok: true } | { ok: false; error: string; refresh?: boolean }

export type InviteStatus = 'pending' | 'used' | 'revoked' | 'expired'

export interface InviteView {
  id: string
  email: string
  status: InviteStatus
  invitedBy: string | null
  requestId: string | null
  expiresAt: Date
  usedAt: Date | null
  usedByUserId: string | null
  revokedAt: Date | null
  /** When the email with the link was accepted for delivery; null if sending failed. */
  sentAt: Date | null
  createdAt: Date
}

export interface InviteRequestView {
  id: string
  email: string
  name: string | null
  note: string | null
  status: InviteRequestStatus
  createdAt: Date
  decidedAt: Date | null
  decidedBy: string | null
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

export function isValidEmail(email: string): boolean {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
}

export function hashInviteToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

export function inviteUrl(token: string): string {
  return `${APP_URL}/sign-up?invite=${encodeURIComponent(token)}`
}

const SEND_FAILED = 'Invito creato, ma l’email non è partita. Riprova con «Invia di nuovo» nella lista degli inviti.'

function statusOf(row: { usedAt: Date | null; revokedAt: Date | null; expiresAt: Date }): InviteStatus {
  if (row.usedAt) return 'used'
  if (row.revokedAt) return 'revoked'
  if (row.expiresAt.getTime() <= Date.now()) return 'expired'
  return 'pending'
}

function usable(tokenHash: string) {
  return and(eq(invite.tokenHash, tokenHash), isNull(invite.usedAt), isNull(invite.revokedAt), gt(invite.expiresAt, new Date()))
}

const emailIs = (email: string) => eq(sql`lower(${user.email})`, email)
const inviteEmailIs = (email: string) => eq(sql`lower(${invite.email})`, email)

async function userExists(email: string): Promise<boolean> {
  const [row] = await db.select({ id: user.id }).from(user).where(emailIs(email)).limit(1)
  return row !== undefined
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

function isUniqueViolation(error: unknown): boolean {
  const code = (error as { code?: unknown; cause?: { code?: unknown } } | null)?.code ?? (error as { cause?: { code?: unknown } } | null)?.cause?.code
  return code === '23505'
}

/**
 * Makes the only usable link for `email`: earlier unused ones are revoked in the same transaction,
 * and the partial unique index on active invites makes a concurrent issuer fail instead of leaving
 * two working links.
 */
async function issueInvite(
  tx: Tx,
  email: string,
  options: { invitedBy: string | null; requestId?: string | null; ttlMs?: number },
): Promise<{ id: string; token: string; url: string; expiresAt: Date }> {
  const token = randomBytes(32).toString('base64url')
  const id = randomUUID()
  // createdAt comes from the app clock like expiresAt, not from the column default: the columns have
  // no time zone, and the admin-access cooldown compares createdAt with app time.
  const now = new Date()
  const expiresAt = new Date(now.getTime() + (options.ttlMs ?? INVITE_TTL_MS))
  await tx
    .update(invite)
    .set({ revokedAt: new Date() })
    .where(and(inviteEmailIs(email), isNull(invite.usedAt), isNull(invite.revokedAt)))
  try {
    await tx.insert(invite).values({ id, email, tokenHash: hashInviteToken(token), invitedBy: options.invitedBy, requestId: options.requestId ?? null, expiresAt, createdAt: now })
  } catch (error) {
    if (isUniqueViolation(error)) throw new InviteError('Un altro invito per questo indirizzo è appena stato creato. Ricarica la pagina.')
    throw error
  }
  return { id, token, url: inviteUrl(token), expiresAt }
}

/** An error whose message is meant for the administrator. */
export class InviteError extends Error {}

async function mailInvite(inviteId: string, email: string, url: string, expiresAt: Date): Promise<boolean> {
  try {
    await sendEmail(inviteEmail(email, url, expiresAt))
    await db.update(invite).set({ sentAt: new Date() }).where(eq(invite.id, inviteId))
    return true
  } catch (error) {
    console.error('[bacheca] invite email failed:', error instanceof Error ? error.message : error)
    return false
  }
}

/**
 * Admin: creates an invite for exactly this email and mails the link. Only the newest link works.
 * The invite stays valid when the email cannot be sent: the result says so, and «Invia di nuovo»
 * issues a fresh link. Refuses an invalid email or an existing account.
 */
export async function createInvite(rawEmail: string, options: { invitedBy: string | null; requestId?: string | null }): Promise<InviteResult> {
  const email = normalizeEmail(rawEmail)
  if (!isValidEmail(email)) return { ok: false, error: 'Indirizzo email non valido.' }
  if (await userExists(email)) return { ok: false, error: 'Esiste già un account con questo indirizzo email.' }
  try {
    const issued = await db.transaction((tx) => issueInvite(tx, email, options))
    return (await mailInvite(issued.id, email, issued.url, issued.expiresAt)) ? { ok: true } : { ok: false, error: SEND_FAILED, refresh: true }
  } catch (error) {
    if (error instanceof InviteError) return { ok: false, error: error.message, refresh: true }
    throw error
  }
}

/** The invite behind a sign-up link, if it can still be used. */
export async function findUsableInvite(token: string): Promise<{ id: string; email: string; expiresAt: Date } | null> {
  if (!token || token.length > 128) return null
  const [row] = await db
    .select({ id: invite.id, email: invite.email, expiresAt: invite.expiresAt })
    .from(invite)
    .where(usable(hashInviteToken(token)))
    .limit(1)
  return row ?? null
}

/** True when `token` is a usable invite for exactly `rawEmail`. */
export async function isUsableInviteFor(token: string, rawEmail: string): Promise<boolean> {
  const found = await findUsableInvite(token)
  return found !== null && normalizeEmail(found.email) === normalizeEmail(rawEmail)
}

/**
 * Marks the invite used in a single statement, so one link can create one account even under
 * concurrent sign-ups. Returns the invite id, or null when the token is not usable for this email.
 * The sign-up that claimed it either consumes it (consumeInvite) or, failing, releases it.
 */
export async function claimInvite(token: string, rawEmail: string): Promise<string | null> {
  if (!token || token.length > 128) return null
  const rows = await db
    .update(invite)
    .set({ usedAt: new Date() })
    .where(and(usable(hashInviteToken(token)), inviteEmailIs(normalizeEmail(rawEmail))))
    .returning({ id: invite.id })
  return rows[0]?.id ?? null
}

/**
 * Gives a claimed invite back when the sign-up that claimed it failed, so the link still works.
 * Safe even if an account was created after all: the invite names one email, and an email has one account.
 */
export async function releaseInviteClaim(token: string): Promise<void> {
  if (!token || token.length > 128) return
  await db
    .update(invite)
    .set({ usedAt: null })
    .where(and(eq(invite.tokenHash, hashInviteToken(token)), isNull(invite.usedByUserId), isNull(invite.revokedAt)))
}

/**
 * Records which account an invite created; runs once the user row exists. Sets usedAt again: a
 * concurrent failed sign-up for the same invite may have released the claim in between.
 */
export async function consumeInvite(token: string, userId: string): Promise<void> {
  await db
    .update(invite)
    .set({ usedByUserId: userId, usedAt: new Date() })
    .where(and(eq(invite.tokenHash, hashInviteToken(token)), isNull(invite.usedByUserId)))
}

export async function listInvites(): Promise<InviteView[]> {
  const rows = await db.select().from(invite).orderBy(desc(invite.createdAt)).limit(500)
  return rows.map(({ tokenHash: _, ...row }) => ({ ...row, status: statusOf(row) }))
}

export async function listInviteRequests(status?: InviteRequestStatus): Promise<InviteRequestView[]> {
  const query = db.select().from(inviteRequest)
  const rows = await (status ? query.where(eq(inviteRequest.status, status)) : query).orderBy(desc(inviteRequest.createdAt)).limit(500)
  return rows
}

/**
 * Public: records a request and notifies the admin. Always succeeds for a well-formed email, so the
 * answer never reveals whether an address already has an account or a pending request.
 */
export async function requestInvite(input: { email: string; name?: string | null; note?: string | null }): Promise<InviteResult> {
  const email = normalizeEmail(input.email)
  if (!isValidEmail(email)) return { ok: false, error: 'Inserisci un indirizzo email valido.' }
  const name = input.name?.trim().slice(0, MAX_NAME) || null
  const note = input.note?.trim().slice(0, MAX_NOTE) || null
  if (await userExists(email)) return { ok: true }

  const inserted = await db
    .insert(inviteRequest)
    .values({ id: randomUUID(), email, name, note })
    .onConflictDoNothing()
    .returning({ id: inviteRequest.id })
  if (inserted.length > 0) {
    await sendEmail(inviteRequestNotice(ADMIN_EMAIL, { email, name, note }, `${APP_URL}/admin/invites`)).catch((error) =>
      console.error('[bacheca] invite request notice failed:', error instanceof Error ? error.message : error),
    )
  }
  return { ok: true }
}

/**
 * Admin: approves a pending request and mails the invite. The approval and the invite are one
 * transaction; a failed email leaves both in place and says so. The caller must check the admin role.
 */
export async function approveRequest(requestId: string, adminUserId: string): Promise<InviteResult> {
  let issued: { id: string; email: string; url: string; expiresAt: Date } | null
  try {
    issued = await db.transaction(async (tx) => {
      const [request] = await tx
        .update(inviteRequest)
        .set({ status: 'approved', decidedAt: new Date(), decidedBy: adminUserId })
        .where(and(eq(inviteRequest.id, requestId), eq(inviteRequest.status, 'pending')))
        .returning({ email: inviteRequest.email })
      if (!request) return null
      const email = normalizeEmail(request.email)
      const [existing] = await tx.select({ id: user.id }).from(user).where(emailIs(email)).limit(1)
      // Throwing rolls the approval back: the request stays pending.
      if (existing) throw new InviteError('Esiste già un account con questo indirizzo email.')
      const invited = await issueInvite(tx, email, { invitedBy: adminUserId, requestId })
      return { id: invited.id, email, url: invited.url, expiresAt: invited.expiresAt }
    })
  } catch (error) {
    if (error instanceof InviteError) return { ok: false, error: error.message }
    throw error
  }
  if (!issued) return { ok: false, error: 'Richiesta non trovata o già gestita.' }
  return (await mailInvite(issued.id, issued.email, issued.url, issued.expiresAt)) ? { ok: true } : { ok: false, error: SEND_FAILED, refresh: true }
}

/** Admin: rejects a pending request. No email is sent. */
export async function rejectRequest(requestId: string, adminUserId: string): Promise<InviteResult> {
  const rows = await db
    .update(inviteRequest)
    .set({ status: 'rejected', decidedAt: new Date(), decidedBy: adminUserId })
    .where(and(eq(inviteRequest.id, requestId), eq(inviteRequest.status, 'pending')))
    .returning({ id: inviteRequest.id })
  return rows.length > 0 ? { ok: true } : { ok: false, error: 'Richiesta non trovata o già gestita.' }
}

/**
 * Admin: a fresh link for the address of an invite that created no account (unused, expired,
 * revoked, or claimed by a sign-up that never finished). The older link stops working.
 */
export async function resendInvite(inviteId: string, adminUserId: string): Promise<InviteResult> {
  const [row] = await db
    .select({ email: invite.email, requestId: invite.requestId })
    .from(invite)
    .where(and(eq(invite.id, inviteId), isNull(invite.usedByUserId)))
    .limit(1)
  if (!row) return { ok: false, error: 'Invito non trovato o già usato.' }
  return createInvite(row.email, { invitedBy: adminUserId, requestId: row.requestId })
}

/** Admin: revokes an invite that has not been used yet. */
export async function revokeInvite(inviteId: string): Promise<InviteResult> {
  const rows = await db
    .update(invite)
    .set({ revokedAt: new Date() })
    .where(and(eq(invite.id, inviteId), isNull(invite.usedAt), isNull(invite.revokedAt)))
    .returning({ id: invite.id })
  return rows.length > 0 ? { ok: true } : { ok: false, error: 'Invito non trovato, già usato o già revocato.' }
}

// ---------------------------------------------------------------------------
// The administrator's account
//
// No account, the administrator's included, exists before its owner proved control of the mailbox.
// The administrator gets in through a link mailed to ADMIN_EMAIL (an invite for that address):
// with no account yet it opens the normal invite sign-up; with an unverified account (from before
// email verification existed, or made by someone else who typed that address) it sets a new password
// on that account, which also verifies it and ends its sessions. The generic verification link is
// refused for an administrator account that was not created through such a link (see auth.ts),
// because clicking it would only prove the mailbox, not who chose the password.
// ---------------------------------------------------------------------------

/** True once the administrator's account is verified: from then on nobody can request the link. */
async function adminAccountVerified(): Promise<boolean> {
  const [row] = await db.select({ id: user.id }).from(user).where(and(emailIs(ADMIN_EMAIL), eq(user.emailVerified, true))).limit(1)
  return row !== undefined
}

/**
 * Public («Sono l’amministratore»): mails an access link to ADMIN_EMAIL when the administrator has
 * no verified account yet, at most once per cooldown. Says nothing about what it did: the caller
 * always shows the same answer.
 */
export async function requestAdminAccess(): Promise<void> {
  if (await adminAccountVerified()) return
  const issued = await db.transaction(async (tx) => {
    // One request at a time: the cooldown check and the new link are serialized.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('bacheca:admin-access'))`)
    const [recent] = await tx
      .select({ id: invite.id })
      .from(invite)
      .where(and(inviteEmailIs(ADMIN_EMAIL), isNull(invite.invitedBy), gt(invite.createdAt, new Date(Date.now() - ADMIN_ACCESS_COOLDOWN_MS))))
      .limit(1)
    if (recent) return null
    return issueInvite(tx, ADMIN_EMAIL, { invitedBy: null, ttlMs: ADMIN_ACCESS_TTL_MS })
  })
  if (!issued) return
  try {
    await sendEmail(adminAccessEmail(ADMIN_EMAIL, issued.url, issued.expiresAt))
    await db.update(invite).set({ sentAt: new Date() }).where(eq(invite.id, issued.id))
  } catch (error) {
    console.error('[bacheca] admin access email failed:', error instanceof Error ? error.message : error)
  }
}

/** For the sign-up page: this invite is the administrator's and an unverified account already has the address. */
export async function inviteReclaimsAdminAccount(inviteEmailAddress: string): Promise<boolean> {
  const email = normalizeEmail(inviteEmailAddress)
  if (email !== ADMIN_EMAIL) return false
  const [row] = await db.select({ verified: user.emailVerified }).from(user).where(emailIs(email)).limit(1)
  return row !== undefined && !row.verified
}

/**
 * True when this administrator account was created from a link mailed to ADMIN_EMAIL, so whoever
 * chose its password held the mailbox. Only then may the ordinary verification link verify it.
 */
export async function adminAccountCameFromInvite(userId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: invite.id })
    .from(invite)
    .where(and(eq(invite.usedByUserId, userId), inviteEmailIs(ADMIN_EMAIL)))
    .limit(1)
  return row !== undefined
}

/**
 * Takes over the unverified administrator account with the access link: sets the password (hashed
 * by the caller with Better Auth's hasher), verifies the email, makes it admin and ends every session
 * it had. One transaction: the link is spent only if all of it happens.
 */
export async function reclaimAdminAccount(token: string, passwordHash: string): Promise<InviteResult> {
  if (!token || token.length > 128) return { ok: false, error: 'Il link non è valido o è scaduto.' }
  const outcome = await db.transaction(async (tx): Promise<InviteResult & { userId?: string }> => {
    const [owner] = await tx.select({ id: user.id, verified: user.emailVerified }).from(user).where(emailIs(ADMIN_EMAIL)).for('update').limit(1)
    if (!owner) return { ok: false, error: 'Non c’è un account da riprendere: apri di nuovo il link per crearlo.' }
    if (owner.verified) return { ok: false, error: 'L’account amministratore è già attivo: accedi con la tua password.' }
    const [claimed] = await tx
      .update(invite)
      .set({ usedAt: new Date(), usedByUserId: owner.id })
      .where(and(usable(hashInviteToken(token)), inviteEmailIs(ADMIN_EMAIL)))
      .returning({ id: invite.id })
    if (!claimed) return { ok: false, error: 'Il link non è valido o è scaduto. Chiedi un nuovo link di accesso.' }

    const now = new Date()
    const updated = await tx
      .update(account)
      .set({ password: passwordHash, updatedAt: now })
      .where(and(eq(account.userId, owner.id), eq(account.providerId, 'credential')))
      .returning({ id: account.id })
    if (updated.length === 0) {
      await tx.insert(account).values({ id: randomUUID(), accountId: owner.id, providerId: 'credential', userId: owner.id, password: passwordHash, createdAt: now, updatedAt: now })
    }
    await tx.update(user).set({ name: 'Amministratore', image: null, emailVerified: true, role: 'admin', updatedAt: now }).where(eq(user.id, owner.id))
    await tx.delete(session).where(eq(session.userId, owner.id))
    // Nothing the unverified holder of this address set up is the administrator's: not the handle and
    // name they chose (their messages must not become the administrator's), not their channel
    // memberships, other sign-in methods, agent identities or OAuth grants. The administrator onboards afresh.
    await tx.delete(profile).where(eq(profile.userId, owner.id))
    await tx.delete(channelMember).where(eq(channelMember.userId, owner.id))
    await tx.delete(account).where(and(eq(account.userId, owner.id), ne(account.providerId, 'credential')))
    await tx.update(mcpAgentIdentity).set({ deletedAt: now }).where(and(eq(mcpAgentIdentity.userId, owner.id), isNull(mcpAgentIdentity.deletedAt)))
    await tx.execute(sql`delete from "oauthConsent" where "userId" = ${owner.id}`)
    await tx.execute(sql`delete from "oauthRefreshToken" where "userId" = ${owner.id}`)
    await tx.execute(sql`delete from "oauthAccessToken" where "userId" = ${owner.id}`)
    return { ok: true, userId: owner.id }
  })
  if (outcome.ok && outcome.userId) {
    // Scheduled messages of the previous holder's agents (board side, after the commit).
    await cancelAgentSchedules({ userId: outcome.userId }).catch((error: unknown) =>
      console.error('[bacheca] reclaim: agent schedules not canceled:', error instanceof Error ? error.message : error),
    )
  }
  return outcome.ok ? { ok: true } : outcome
}
