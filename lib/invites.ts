import 'server-only'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { and, eq, gt, isNull, sql } from 'drizzle-orm'
import type { BetterAuthPlugin } from 'better-auth'
import { APIError, createAuthMiddleware } from 'better-auth/api'
import { INVITE_REQUIRED, isValidEmail, normalizeEmail } from '@/lib/accounts/credentials'
import { INVITE_REQUEST_LIMITS } from '@/lib/accounts/invite-request'
import { fullName } from '@/lib/accounts/profile'
import { rateLimited } from '@/lib/accounts/rate-limit'
import { ACCOUNT_PATHS, ADMIN_ACCESS_COOLDOWN_MS, ADMIN_ACCESS_TTL_MS, INVITE_TTL_MS, inviteUrl } from '@/lib/accounts/routes'
import { adminEmail } from '@/lib/accounts/status'
import { APP_URL } from '@/lib/app-url'
import { db } from '@/lib/db'
import { findSpaceInvitation } from './spaces/invitations'
import { SPACE_INVITE } from './spaces/model'
import { invite, inviteRequest, member, profile, user } from '@/lib/db/schema'
import { adminAccessEmail, emailConfigured, inviteEmail, inviteRequestNotice, sendEmail } from '@/lib/email'

const REQUEST_WINDOW_MS = 60 * 60 * 1000
const REQUESTS_PER_WINDOW = 50

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

export type Outcome<Failure extends string> = { ok: true } | { ok: false; reason: Failure }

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
  if (SPACE_INVITE.test(token)) return findSpaceInvitation(token)
  const [row] = await db
    .select({ email: invite.email, firstName: profile.firstName, lastName: profile.lastName })
    .from(invite)
    .leftJoin(profile, eq(profile.userId, invite.invitedBy))
    .where(usable(token))
    .limit(1)
  if (!row) return null
  return { email: row.email, inviter: row.firstName && row.lastName ? fullName(row.firstName, row.lastName) : null }
}

export async function isUsableInviteFor(token: string, rawEmail: string): Promise<boolean> {
  if (!isInviteToken(token)) return false
  if (SPACE_INVITE.test(token)) return (await findSpaceInvitation(token))?.email === normalizeEmail(rawEmail)
  const [found] = await db
    .select({ id: invite.id })
    .from(invite)
    .where(and(usable(token), inviteEmailIs(normalizeEmail(rawEmail))))
    .limit(1)
  return Boolean(found)
}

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
  await db.transaction(async (tx) => {
    const linked = await tx
      .update(invite)
      .set({ usedByUserId: userId })
      .where(
        and(eq(invite.tokenHash, hashToken(token)), isNull(invite.usedByUserId), isNull(invite.revokedAt), sql`${invite.usedAt} is not null`),
      )
      .returning({ id: invite.id })
    if (!linked.length) throw APIError.from('BAD_REQUEST', INVITE_REQUIRED)
    await tx.insert(member).values({ id: randomUUID(), userId, organizationId: 'interno' }).onConflictDoNothing()
  })
}

function inviteTokenOf(body: unknown): string | null {
  const token = (body as { inviteToken?: unknown } | undefined)?.inviteToken
  return isInviteToken(token) ? token : null
}

const SEND_CODE = '/email-otp/send-verification-otp'
const SIGN_IN = '/sign-in/email-otp'

async function mayReceiveCode(email: string, token: string | null) {
  if (token) return isUsableInviteFor(token, email)
  const [account] = await db
    .select({ id: user.id })
    .from(user)
    .where(and(eq(sql`lower(${user.email})`, email), isNull(user.suspendedAt)))
    .limit(1)
  return Boolean(account)
}

export function inviteGate() {
  const claims = new WeakMap<object, { token?: string }>()
  return {
    id: 'invite-gate',
    async onRequest(request, context) {
      if (!new URL(request.url).pathname.endsWith(SIGN_IN)) return
      const claim = {}
      claims.set(request, claim)
      claims.set(context, claim)
    },
    async onResponse(_, context) {
      const token = claims.get(context)?.token
      if (token) await releaseInviteClaim(token)
    },
    init: () => ({
      options: {
        databaseHooks: {
          user: {
            create: {
              before: async (account: { email: string }, ctx) => {
                const token = inviteTokenOf(ctx?.body)
                const claim = ctx?.request && claims.get(ctx.request)
                if (claim && token && SPACE_INVITE.test(token) && (await isUsableInviteFor(token, account.email))) return
                if (!claim || !token || SPACE_INVITE.test(token) || !(await claimInvite(token, account.email)))
                  throw APIError.from('BAD_REQUEST', INVITE_REQUIRED)
                claim.token = token
              },
              after: async (account: { id: string }, ctx) => {
                const claim = ctx?.request && claims.get(ctx.request)
                if (!claim?.token) return
                await consumeInvite(claim.token, account.id)
                delete claim.token
              },
            },
          },
        },
      },
    }),
    hooks: {
      before: [
        {
          matcher: (ctx) => ctx.path === SEND_CODE,
          handler: createAuthMiddleware(async (ctx) => {
            const body = ctx.body
            if (body?.type !== 'sign-in' || typeof body.email !== 'string' || !isValidEmail(body.email)) {
              throw APIError.fromStatus('BAD_REQUEST', { message: 'Richiesta non valida.' })
            }
            const email = normalizeEmail(body.email)
            if (!emailConfigured()) {
              throw APIError.from('SERVICE_UNAVAILABLE', { code: 'EMAIL_UNAVAILABLE', message: 'Servizio email non disponibile.' })
            }
            if ((await rateLimited('verificationIp')) || (await rateLimited('verificationEmail', email))) {
              throw APIError.fromStatus('TOO_MANY_REQUESTS', { message: 'Troppi invii. Riprova tra qualche minuto.' })
            }
            const token = inviteTokenOf(body)
            if (await mayReceiveCode(email, token)) return
            if (token) throw APIError.from('BAD_REQUEST', INVITE_REQUIRED)
            return ctx.json({ success: true })
          }),
        },
        {
          matcher: (ctx) => ctx.path === SIGN_IN,
          handler: createAuthMiddleware(async (ctx) => {
            const token = inviteTokenOf(ctx.body)
            if (token && (typeof ctx.body.email !== 'string' || !(await isUsableInviteFor(token, ctx.body.email)))) {
              throw APIError.from('BAD_REQUEST', INVITE_REQUIRED)
            }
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

type IssuedInvite = { id: string; email: string; url: string; expiresAt: Date; inviter?: string }

async function issueInvite(tx: Tx, email: string, invitedBy: string | null, requestId: string | null): Promise<IssuedInvite> {
  const token = randomBytes(32).toString('base64url')
  const id = randomUUID()
  const now = new Date()
  const expiresAt = new Date(now.getTime() + (invitedBy === null ? ADMIN_ACCESS_TTL_MS : INVITE_TTL_MS))
  await tx.update(invite).set({ revokedAt: now }).where(and(inviteEmailIs(email), unused))
  const [created] = await tx
    .insert(invite)
    .values({ id, email, tokenHash: hashToken(token), invitedBy, requestId, expiresAt, createdAt: now })
    .onConflictDoNothing()
    .returning({ id: invite.id })
  if (!created) throw new InviteError('concurrent_invite')
  const [sender] = invitedBy
    ? await tx.select({ firstName: profile.firstName, lastName: profile.lastName }).from(profile).where(eq(profile.userId, invitedBy)).limit(1)
    : []
  return { id, email, url: inviteUrl(APP_URL, token), expiresAt, inviter: sender && fullName(sender.firstName, sender.lastName) }
}

async function deliverInvite(issued: IssuedInvite, template: typeof inviteEmail): Promise<Outcome<InviteFailure>> {
  try {
    await sendEmail(template(issued.email, issued.url, issued.expiresAt, issued.inviter))
    await db.update(invite).set({ sentAt: new Date() }).where(eq(invite.id, issued.id))
    return { ok: true }
  } catch (error) {
    console.error('[t-board] invite email failed:', error instanceof Error ? error.message : error)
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
  const email = adminEmail()
  const issued = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('t-board:admin-access'))`)
    if (await userExists(tx, email)) return null
    const [recent] = await tx
      .select({ id: invite.id })
      .from(invite)
      .where(and(inviteEmailIs(email), isNull(invite.invitedBy), gt(invite.createdAt, new Date(Date.now() - ADMIN_ACCESS_COOLDOWN_MS))))
      .limit(1)
    if (recent) return null
    return issueInvite(tx, email, null, null)
  })
  if (issued) await deliverInvite(issued, adminAccessEmail)
}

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
    await sendEmail(inviteRequestNotice(adminEmail(), { email, name, note }, `${APP_URL}${ACCOUNT_PATHS.admin}`)).catch((error) =>
      console.error('[t-board] invite request notice failed:', error instanceof Error ? error.message : error),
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

export async function rejectRequest(requestId: string, adminUserId: string): Promise<boolean> {
  return (await decideRequest(db, requestId, adminUserId, 'rejected')) !== undefined
}

export async function revokeInvite(inviteId: string): Promise<boolean> {
  const [revoked] = await db
    .update(invite)
    .set({ revokedAt: new Date() })
    .where(and(eq(invite.id, inviteId), unused))
    .returning({ id: invite.id })
  return revoked !== undefined
}
