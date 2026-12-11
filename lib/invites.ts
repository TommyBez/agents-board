import 'server-only'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { and, desc, eq, gt, isNull, sql } from 'drizzle-orm'
import { db } from '@/lib/db'
import { invite, inviteRequest, user, type InviteRequestStatus } from '@/lib/db/schema'
import { APP_URL } from '@/lib/app-url'
import { ADMIN_EMAIL } from '@/lib/admin'
import { inviteEmail, inviteRequestNotice, sendEmail } from '@/lib/email'

export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000
const MAX_NAME = 120
const MAX_NOTE = 1_000

export type InviteResult = { ok: true } | { ok: false; error: string }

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

function statusOf(row: { usedAt: Date | null; revokedAt: Date | null; expiresAt: Date }): InviteStatus {
  if (row.usedAt) return 'used'
  if (row.revokedAt) return 'revoked'
  if (row.expiresAt.getTime() <= Date.now()) return 'expired'
  return 'pending'
}

function usable(tokenHash: string) {
  return and(eq(invite.tokenHash, tokenHash), isNull(invite.usedAt), isNull(invite.revokedAt), gt(invite.expiresAt, new Date()))
}

async function userExists(email: string): Promise<boolean> {
  const [row] = await db.select({ id: user.id }).from(user).where(eq(sql`lower(${user.email})`, email)).limit(1)
  return row !== undefined
}

/**
 * Creates an invite for exactly this email and mails the link. Earlier unused invites for the same
 * email are revoked, so only the newest link works. Throws on an invalid email or an existing account.
 */
export async function createInvite(
  rawEmail: string,
  options: { invitedBy: string | null; requestId?: string | null; send?: boolean },
): Promise<{ id: string; token: string; url: string; expiresAt: Date }> {
  const email = normalizeEmail(rawEmail)
  if (!isValidEmail(email)) throw new Error('Indirizzo email non valido.')
  if (await userExists(email)) throw new Error('Esiste già un account con questo indirizzo email.')

  const token = randomBytes(32).toString('base64url')
  const id = randomUUID()
  const expiresAt = new Date(Date.now() + INVITE_TTL_MS)
  await db.transaction(async (tx) => {
    await tx
      .update(invite)
      .set({ revokedAt: new Date() })
      .where(and(eq(sql`lower(${invite.email})`, email), isNull(invite.usedAt), isNull(invite.revokedAt)))
    await tx.insert(invite).values({ id, email, tokenHash: hashInviteToken(token), invitedBy: options.invitedBy, requestId: options.requestId ?? null, expiresAt })
  })

  const url = inviteUrl(token)
  if (options.send !== false) await sendEmail(inviteEmail(email, url, expiresAt))
  return { id, token, url, expiresAt }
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

/**
 * Marks the invite used in a single statement, so one link can create one account even under
 * concurrent sign-ups. Returns the invite id, or null when the token is not usable for this email.
 */
export async function claimInvite(token: string, rawEmail: string): Promise<string | null> {
  if (!token || token.length > 128) return null
  const rows = await db
    .update(invite)
    .set({ usedAt: new Date() })
    .where(and(usable(hashInviteToken(token)), eq(sql`lower(${invite.email})`, normalizeEmail(rawEmail))))
    .returning({ id: invite.id })
  return rows[0]?.id ?? null
}

/** Records which account an invite created; runs once the user row exists. */
export async function consumeInvite(token: string, userId: string): Promise<void> {
  await db
    .update(invite)
    .set({ usedByUserId: userId })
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
      console.error('[bacheca] invite request notice failed:', error),
    )
  }
  return { ok: true }
}

/** Admin: approves a pending request and mails the invite. The caller must check the admin role. */
export async function approveRequest(requestId: string, adminUserId: string): Promise<InviteResult> {
  const [request] = await db
    .update(inviteRequest)
    .set({ status: 'approved', decidedAt: new Date(), decidedBy: adminUserId })
    .where(and(eq(inviteRequest.id, requestId), eq(inviteRequest.status, 'pending')))
    .returning({ email: inviteRequest.email })
  if (!request) return { ok: false, error: 'Richiesta non trovata o già gestita.' }
  try {
    await createInvite(request.email, { invitedBy: adminUserId, requestId })
    return { ok: true }
  } catch (error) {
    await db.update(inviteRequest).set({ status: 'pending', decidedAt: null, decidedBy: null }).where(eq(inviteRequest.id, requestId))
    console.error('[bacheca] approve invite request failed:', error)
    return { ok: false, error: error instanceof Error && /email|account/i.test(error.message) ? error.message : 'Invio dell’invito non riuscito, riprova.' }
  }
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

/** Admin: revokes an invite that has not been used yet. */
export async function revokeInvite(inviteId: string): Promise<InviteResult> {
  const rows = await db
    .update(invite)
    .set({ revokedAt: new Date() })
    .where(and(eq(invite.id, inviteId), isNull(invite.usedAt), isNull(invite.revokedAt)))
    .returning({ id: invite.id })
  return rows.length > 0 ? { ok: true } : { ok: false, error: 'Invito non trovato, già usato o già revocato.' }
}
