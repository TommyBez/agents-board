import 'server-only'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { and, eq, gt, isNull, sql } from 'drizzle-orm'
import type { BetterAuthPlugin } from 'better-auth'
import { APIError, createAuthMiddleware, isAPIError } from 'better-auth/api'
import { INVITE_REQUIRED, isValidEmail, normalizeEmail } from '@/lib/accounts/credentials'
import { INVITE_REQUEST_LIMITS } from '@/lib/accounts/invite-request'
import { ACCOUNT_PATHS, ADMIN_ACCESS_COOLDOWN_MS, ADMIN_ACCESS_TTL_MS, INVITE_TTL_MS, inviteUrl } from '@/lib/accounts/routes'
import { ADMIN_EMAIL } from '@/lib/accounts/status'
import { APP_URL } from '@/lib/app-url'
import { db } from '@/lib/db'
import { invite, inviteRequest, user } from '@/lib/db/schema'
import { adminAccessEmail, inviteEmail, inviteRequestNotice, sendEmail } from '@/lib/email'

const REQUEST_WINDOW_MS = 60 * 60 * 1000
const REQUESTS_PER_WINDOW = 50

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

export type Outcome<Failure extends string> = { ok: true } | { ok: false; reason: Failure }

// not_sent and concurrent_invite leave committed changes the administrator should see.
export type InviteFailure = 'invalid_email' | 'account_exists' | 'request_unavailable' | 'invite_unavailable' | 'concurrent_invite' | 'not_sent'

const inviteEmailIs = (email: string) => eq(sql`lower(${invite.email})`, email)
const unused = and(isNull(invite.usedAt), isNull(invite.revokedAt))

async function userExists(reader: Pick<typeof db, 'select'>, email: string): Promise<boolean> {
  const [row] = await reader.select({ id: user.id }).from(user).where(eq(sql`lower(${user.email})`, email)).limit(1)
  return row !== undefined
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

function isInviteToken(value: unknown): value is string {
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

function inviteTokenOf(body: unknown): string | null {
  const token = (body as { inviteToken?: unknown } | undefined)?.inviteToken
  return isInviteToken(token) ? token : null
}

const SIGN_UP = '/sign-up/email'

// The precheck can succeed for two concurrent signups. Only the request that won the
// database claim may release it on rollback. Better Auth scopes this context to one request.
const claims = new WeakMap<object, string>()

// Every account starts from an invitation: check it, claim it with the account insert and consume it once committed.
export function inviteGate() {
  return {
    id: 'invite-gate',
    init: () => ({
      options: {
        databaseHooks: {
          user: {
            create: {
              // A 403 here makes Better Auth answer with a fake success. An invalid invite needs a 400.
              before: async (account: { email: string }, ctx) => {
                const token = inviteTokenOf(ctx?.body)
                if (!ctx || !token || !(await claimInvite(token, account.email))) throw APIError.from('BAD_REQUEST', INVITE_REQUIRED)
                claims.set(ctx.context, token)
              },
              after: async (account: { id: string }, ctx) => {
                const token = ctx && claims.get(ctx.context)
                if (token) await consumeInvite(token, account.id)
              },
            },
          },
        },
      },
    }),
    hooks: {
      // Sign-up answers the same for an existing and an unknown address only if the invite is checked
      // first: Better Auth looks for a duplicate before any database hook runs.
      before: [
        {
          matcher: (ctx) => ctx.path === SIGN_UP,
          handler: createAuthMiddleware(async (ctx) => {
            const token = inviteTokenOf(ctx.body)
            const email = (ctx.body as { email?: unknown } | undefined)?.email
            if (!token || typeof email !== 'string' || !(await isUsableInviteFor(token, email))) {
              throw APIError.from('BAD_REQUEST', INVITE_REQUIRED)
            }
          }),
        },
      ],
      // Invite claims use a separate connection and survive a Better Auth transaction rollback.
      after: [
        {
          matcher: (ctx) => ctx.path === SIGN_UP,
          handler: createAuthMiddleware(async (ctx) => {
            if (!isAPIError(ctx.context.returned)) return
            const token = claims.get(ctx.context)
            if (token) await releaseInviteClaim(token)
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin
}

class InviteError extends Error {
  constructor(readonly reason: InviteFailure) {
    super(reason)
  }
}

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
  if (!created) throw new InviteError('concurrent_invite')
  return { id, email, url: inviteUrl(APP_URL, token), expiresAt }
}

// Deliver only committed links. A failed send leaves the link valid and visible for a resend.
async function deliverInvite(issued: IssuedInvite, template: typeof inviteEmail): Promise<Outcome<InviteFailure>> {
  try {
    await sendEmail(template(issued.email, issued.url, issued.expiresAt))
    await db.update(invite).set({ sentAt: new Date() }).where(eq(invite.id, issued.id))
    return { ok: true }
  } catch (error) {
    console.error('[bacheca] invite email failed:', error instanceof Error ? error.message : error)
    return { ok: false, reason: 'not_sent' }
  }
}

type Recipient = { email: string; requestId: string | null }

async function inviteRecipient(recipient: (tx: Tx) => Promise<Recipient>, adminUserId: string): Promise<Outcome<InviteFailure>> {
  try {
    const issued = await db.transaction(async (tx) => {
      const row = await recipient(tx)
      const email = normalizeEmail(row.email)
      if (!isValidEmail(email)) throw new InviteError('invalid_email')
      if (await userExists(tx, email)) throw new InviteError('account_exists')
      return issueInvite(tx, email, adminUserId, row.requestId)
    })
    return deliverInvite(issued, inviteEmail)
  } catch (error) {
    if (error instanceof InviteError) return { ok: false, reason: error.reason }
    throw error
  }
}

export function inviteByEmail(email: string, adminUserId: string): Promise<Outcome<InviteFailure>> {
  return inviteRecipient(async () => ({ email, requestId: null }), adminUserId)
}

export function approveRequest(requestId: string, adminUserId: string): Promise<Outcome<InviteFailure>> {
  return inviteRecipient(async (tx) => {
    const request = await decideRequest(tx, requestId, adminUserId, 'approved')
    if (!request) throw new InviteError('request_unavailable')
    return request
  }, adminUserId)
}

export function resendInvite(inviteId: string, adminUserId: string): Promise<Outcome<InviteFailure>> {
  return inviteRecipient(async (tx) => {
    const [previous] = await tx
      .select({ email: invite.email, requestId: invite.requestId })
      .from(invite)
      .where(and(eq(invite.id, inviteId), isNull(invite.usedByUserId)))
      .limit(1)
    if (!previous) throw new InviteError('invite_unavailable')
    return previous
  }, adminUserId)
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
export async function requestInvite(input: { email: string; name: string; note: string }): Promise<Outcome<'busy' | 'invalid_email'>> {
  const [{ count }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(inviteRequest)
    .where(gt(inviteRequest.createdAt, new Date(Date.now() - REQUEST_WINDOW_MS)))
  if (count >= REQUESTS_PER_WINDOW) return { ok: false, reason: 'busy' }

  const email = normalizeEmail(input.email)
  if (!isValidEmail(email)) return { ok: false, reason: 'invalid_email' }
  if (await userExists(db, email)) return { ok: true }
  const name = input.name.trim().slice(0, INVITE_REQUEST_LIMITS.name) || null
  const note = input.note.trim().slice(0, INVITE_REQUEST_LIMITS.note) || null
  const [created] = await db
    .insert(inviteRequest)
    .values({ id: randomUUID(), email, name, note })
    .onConflictDoNothing()
    .returning({ id: inviteRequest.id })
  if (created) {
    await sendEmail(inviteRequestNotice(ADMIN_EMAIL, { email, name, note }, `${APP_URL}${ACCOUNT_PATHS.admin}`)).catch((error) =>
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

// False when the request is gone or already decided.
export async function rejectRequest(requestId: string, adminUserId: string): Promise<boolean> {
  return (await decideRequest(db, requestId, adminUserId, 'rejected')) !== undefined
}

// False when the invite is gone, used or already revoked.
export async function revokeInvite(inviteId: string): Promise<boolean> {
  const [revoked] = await db
    .update(invite)
    .set({ revokedAt: new Date() })
    .where(and(eq(invite.id, inviteId), unused))
    .returning({ id: invite.id })
  return revoked !== undefined
}
