import 'server-only'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { and, eq, gt, isNull, sql } from 'drizzle-orm'
import { INVITE_LIMITS, normalizeEmail, type AccountResult } from '@/lib/accounts/forms'
import { ADMIN_EMAIL } from '@/lib/admin'
import { APP_URL } from '@/lib/app-url'
import { db } from '@/lib/db'
import { invite, inviteRequest, user } from '@/lib/db/schema'
import { adminAccessEmail, inviteEmail, inviteRequestNotice, sendEmail } from '@/lib/email'

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000
const ADMIN_ACCESS_TTL_MS = 60 * 60 * 1000
const ADMIN_ACCESS_COOLDOWN_MS = 5 * 60 * 1000
const REQUESTS_PER_HOUR_GLOBAL = 50
const REQUEST_UNAVAILABLE = 'Richiesta non trovata o già gestita.'
const SEND_FAILED = 'Invito creato, ma l’email non è partita. Riprova con «Invia di nuovo» nella lista degli inviti.'

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

function isValidEmail(email: string): boolean {
  return email.length <= INVITE_LIMITS.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
}

const inviteEmailIs = (email: string) => eq(sql`lower(${invite.email})`, email)
const unused = and(isNull(invite.usedAt), isNull(invite.revokedAt))

async function userExists(reader: Pick<typeof db, 'select'>, email: string): Promise<boolean> {
  const [row] = await reader.select({ id: user.id }).from(user).where(eq(sql`lower(${user.email})`, email)).limit(1)
  return row !== undefined
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

export function isInviteToken(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 128
}

function usable(token: string) {
  return and(eq(invite.tokenHash, hashToken(token)), unused, gt(invite.expiresAt, new Date()))
}

export async function findUsableInvite(token: string) {
  if (!isInviteToken(token)) return null
  const [row] = await db.select({ email: invite.email }).from(invite).where(usable(token)).limit(1)
  return row ?? null
}

export async function isUsableInviteFor(token: string, rawEmail: string): Promise<boolean> {
  const found = await findUsableInvite(token)
  return found !== null && normalizeEmail(found.email) === normalizeEmail(rawEmail)
}

// The signup precheck is not a reservation. Only one concurrent request can win the update.
export async function claimInvite(token: string, rawEmail: string): Promise<boolean> {
  const rows = await db
    .update(invite)
    .set({ usedAt: new Date() })
    .where(and(usable(token), inviteEmailIs(normalizeEmail(rawEmail))))
    .returning({ id: invite.id })
  return rows.length > 0
}

export async function releaseInviteClaim(token: string): Promise<void> {
  await db
    .update(invite)
    .set({ usedAt: null })
    .where(and(eq(invite.tokenHash, hashToken(token)), isNull(invite.usedByUserId), isNull(invite.revokedAt)))
}

export async function consumeInvite(token: string, userId: string): Promise<void> {
  await db
    .update(invite)
    .set({ usedByUserId: userId })
    .where(and(eq(invite.tokenHash, hashToken(token)), isNull(invite.usedByUserId)))
}

class InviteError extends Error {}
class ConcurrentInvite extends InviteError {}

type IssuedInvite = { id: string; email: string; url: string; expiresAt: Date }

async function issueInvite(tx: Tx, email: string, invitedBy: string | null, requestId: string | null): Promise<IssuedInvite> {
  const token = randomBytes(32).toString('base64url')
  const id = randomUUID()
  // These timestamps have no time zone. The administrator cooldown uses the app clock.
  const now = new Date()
  const expiresAt = new Date(now.getTime() + (invitedBy === null ? ADMIN_ACCESS_TTL_MS : INVITE_TTL_MS))
  await tx.update(invite).set({ revokedAt: now }).where(and(inviteEmailIs(email), unused))
  const [created] = await tx
    .insert(invite)
    .values({ id, email, tokenHash: hashToken(token), invitedBy, requestId, expiresAt, createdAt: now })
    .onConflictDoNothing()
    .returning({ id: invite.id })
  // The partial unique index admits one active link. A lost race also rolls back the approval.
  if (!created) throw new ConcurrentInvite('Un altro invito per questo indirizzo è appena stato creato. Ricarica la pagina.')
  return { id, email, url: `${APP_URL}/sign-up?invite=${encodeURIComponent(token)}`, expiresAt }
}

// Deliver only committed links. A failed send leaves the link valid and visible for a resend.
async function deliverInvite(issued: IssuedInvite, template: typeof inviteEmail): Promise<AccountResult> {
  try {
    await sendEmail(template(issued.email, issued.url, issued.expiresAt))
    await db.update(invite).set({ sentAt: new Date() }).where(eq(invite.id, issued.id))
    return { ok: true }
  } catch (error) {
    console.error('[bacheca] invite email failed:', error instanceof Error ? error.message : error)
    return { ok: false, error: SEND_FAILED, refresh: true }
  }
}

export async function requestAdminAccess(): Promise<void> {
  const issued = await db.transaction(async (tx) => {
    // The cooldown and issuance must be serialized across all server instances.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('bacheca:admin-access'))`)
    if (await userExists(tx, ADMIN_EMAIL)) return null
    const [recent] = await tx
      .select({ id: invite.id })
      .from(invite)
      .where(and(inviteEmailIs(ADMIN_EMAIL), isNull(invite.invitedBy), gt(invite.createdAt, new Date(Date.now() - ADMIN_ACCESS_COOLDOWN_MS))))
      .limit(1)
    if (recent) return null
    return issueInvite(tx, ADMIN_EMAIL, null, null)
  })
  if (issued) await deliverInvite(issued, adminAccessEmail)
}

// The public response must not disclose whether an account or a pending request already exists.
export async function requestInvite(input: { email: string; name: string; note: string }): Promise<AccountResult> {
  const [{ count }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(inviteRequest)
    .where(gt(inviteRequest.createdAt, new Date(Date.now() - 60 * 60 * 1000)))
  if (count >= REQUESTS_PER_HOUR_GLOBAL) return { ok: false, error: 'Stiamo ricevendo molte richieste. Riprova più tardi.' }

  const email = normalizeEmail(input.email)
  if (!isValidEmail(email)) return { ok: false, error: 'Inserisci un indirizzo email valido.' }
  if (await userExists(db, email)) return { ok: true }
  const name = input.name.trim().slice(0, INVITE_LIMITS.name) || null
  const note = input.note.trim().slice(0, INVITE_LIMITS.note) || null
  const [created] = await db
    .insert(inviteRequest)
    .values({ id: randomUUID(), email, name, note })
    .onConflictDoNothing()
    .returning({ id: inviteRequest.id })
  if (created) {
    await sendEmail(inviteRequestNotice(ADMIN_EMAIL, { email, name, note }, `${APP_URL}/admin/invites`)).catch((error) =>
      console.error('[bacheca] invite request notice failed:', error instanceof Error ? error.message : error),
    )
  }
  return { ok: true }
}

async function decideRequest(tx: Pick<typeof db, 'update'>, requestId: string, decidedBy: string, status: 'approved' | 'rejected') {
  const [request] = await tx
    .update(inviteRequest)
    .set({ status, decidedAt: new Date(), decidedBy })
    .where(and(eq(inviteRequest.id, requestId), eq(inviteRequest.status, 'pending')))
    .returning({ email: inviteRequest.email, requestId: inviteRequest.id })
  return request
}

type InviteSource = { email: string } | { requestId: string } | { inviteId: string }

async function recipient(tx: Tx, source: InviteSource, adminUserId: string) {
  if ('email' in source) return { email: source.email, requestId: null }
  if ('requestId' in source) {
    const request = await decideRequest(tx, source.requestId, adminUserId, 'approved')
    if (!request) throw new InviteError(REQUEST_UNAVAILABLE)
    return request
  }
  const [previous] = await tx
    .select({ email: invite.email, requestId: invite.requestId })
    .from(invite)
    .where(and(eq(invite.id, source.inviteId), isNull(invite.usedByUserId)))
    .limit(1)
  if (!previous) throw new InviteError('Invito non trovato o già usato.')
  return previous
}

export async function inviteMember(source: InviteSource, adminUserId: string): Promise<AccountResult> {
  try {
    const issued = await db.transaction(async (tx) => {
      const row = await recipient(tx, source, adminUserId)
      const email = normalizeEmail(row.email)
      if (!isValidEmail(email)) throw new InviteError('Indirizzo email non valido.')
      if (await userExists(tx, email)) throw new InviteError('Esiste già un account con questo indirizzo email.')
      return issueInvite(tx, email, adminUserId, row.requestId)
    })
    return deliverInvite(issued, inviteEmail)
  } catch (error) {
    if (error instanceof ConcurrentInvite) return { ok: false, error: error.message, refresh: true }
    if (error instanceof InviteError) return { ok: false, error: error.message }
    throw error
  }
}

export async function rejectRequest(requestId: string, adminUserId: string): Promise<AccountResult> {
  const request = await decideRequest(db, requestId, adminUserId, 'rejected')
  return request ? { ok: true } : { ok: false, error: REQUEST_UNAVAILABLE }
}

export async function revokeInvite(inviteId: string): Promise<AccountResult> {
  const [revoked] = await db
    .update(invite)
    .set({ revokedAt: new Date() })
    .where(and(eq(invite.id, inviteId), unused))
    .returning({ id: invite.id })
  return revoked ? { ok: true } : { ok: false, error: 'Invito non trovato, già usato o già revocato.' }
}
