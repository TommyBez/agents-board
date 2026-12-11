import 'server-only'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { and, desc, eq, gt, isNull, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { invite, inviteRequest, user, type InviteRequestStatus } from '@/lib/db/schema'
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
// The administrator gets in through a link mailed to ADMIN_EMAIL (an invite for that address), which
// opens the normal invite sign-up. Once that account exists, its owner signs in with its password
// (an unverified one gets a fresh verification link from the sign-in form).
// ---------------------------------------------------------------------------

/**
 * Public («Sono l’amministratore»): mails an access link to ADMIN_EMAIL when the administrator has
 * no account yet, at most once per cooldown. Says nothing about what it did: the caller always shows
 * the same answer.
 */
export async function requestAdminAccess(): Promise<void> {
  if (await userExists(ADMIN_EMAIL)) return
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
