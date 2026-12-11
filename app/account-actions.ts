'use server'

import { headers } from 'next/headers'
import { and, eq, gt, sql } from 'drizzle-orm'
import { createEmailVerificationToken } from 'better-auth/api'
import { verifyOAuthQueryParams } from '@better-auth/oauth-provider'
import { auth } from '@/lib/auth'
import { db } from '@/lib/db'
import { account, inviteRequest, profile, user, type ProfileLink } from '@/lib/db/schema'
import { getSessionUser } from '@/lib/session'
import { isClaimableHandle } from '@/lib/chat'
import { isAdminEmail } from '@/lib/admin'
import { signedOAuthQuery } from '@/lib/app-url'
import { sendEmail, verificationEmail } from '@/lib/email'
import { PERSON_HANDLE_RULES, ensureBoardActor, isValidPersonHandle } from '@/lib/board-actors'
import { revokeAgentAccessForUser } from '@/lib/mcp/revocation'
import {
  adminAccountCameFromInvite,
  approveRequest,
  createInvite,
  normalizeEmail,
  reclaimAdminAccount,
  rejectRequest,
  requestAdminAccess,
  requestInvite,
  resendInvite,
  revokeInvite,
  type InviteResult,
} from '@/lib/invites'

export interface AccountResult {
  ok: boolean
  error?: string
  /** The action changed something even though it reports an error: the page should reload its data. */
  refresh?: boolean
}

const GENERIC_ERROR = 'Qualcosa è andato storto, riprova.'
const MAX_NAME = 60
const MAX_BIO = 500
const MAX_LINKS = 5
const MAX_LINK_LABEL = 40
const MAX_URL = 300

function field(formData: FormData, key: string): string {
  const value = formData.get(key)
  return typeof value === 'string' ? value.trim() : ''
}

// ---------------------------------------------------------------------------
// Throttling (public actions)
// ---------------------------------------------------------------------------

// Sliding windows kept in memory. They are per instance, so they only slow down a single client;
// the database checks in each action bound the total regardless of how many instances run.
const recent = new Map<string, number[]>()

function throttled(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now()
  const hits = (recent.get(key) ?? []).filter((at) => now - at < windowMs)
  if (recent.size > 10_000) recent.clear()
  hits.push(now)
  recent.set(key, hits)
  return hits.length > limit
}

async function clientIp(): Promise<string> {
  const h = await headers()
  return h.get('x-real-ip') ?? h.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown'
}

const TEN_MINUTES = 10 * 60 * 1000

// ---------------------------------------------------------------------------
// Invite requests (public)
// ---------------------------------------------------------------------------

const REQUESTS_PER_HOUR_GLOBAL = 50

export async function submitInviteRequest(_: AccountResult | null, formData: FormData): Promise<AccountResult> {
  try {
    // Honeypot: people never see this field, so anything in it is a bot. Answer as if it worked.
    if (field(formData, 'website')) return { ok: true }
    if (throttled(`request:${await clientIp()}`, 5, TEN_MINUTES)) return { ok: false, error: 'Troppe richieste in poco tempo. Riprova tra qualche minuto.' }

    const [{ count }] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(inviteRequest)
      .where(gt(inviteRequest.createdAt, new Date(Date.now() - 60 * 60 * 1000)))
    if (count >= REQUESTS_PER_HOUR_GLOBAL) return { ok: false, error: 'Stiamo ricevendo molte richieste. Riprova più tardi.' }

    return await requestInvite({ email: field(formData, 'email'), name: field(formData, 'name'), note: field(formData, 'note') })
  } catch (error) {
    console.error('[bacheca] invite request failed:', error)
    return { ok: false, error: GENERIC_ERROR }
  }
}

// ---------------------------------------------------------------------------
// The administrator's access (public)
// ---------------------------------------------------------------------------

/**
 * «Sono l’amministratore»: mails an access link to ADMIN_EMAIL when the administrator has no verified
 * account yet. Always answers the same, whatever happened, so it reveals nothing.
 */
export async function requestAdminAccessAction(_: AccountResult | null, formData: FormData): Promise<AccountResult> {
  try {
    if (field(formData, 'website')) return { ok: true }
    if (throttled(`admin-access:${await clientIp()}`, 3, TEN_MINUTES)) return { ok: true }
    await requestAdminAccess()
  } catch (error) {
    console.error('[bacheca] admin access request failed:', error instanceof Error ? error.message : error)
  }
  return { ok: true }
}

function passwordError(password: string): string | null {
  if (password.length < 8) return 'La password deve avere almeno 8 caratteri.'
  if (password.length > 128) return 'La password è troppo lunga.'
  return null
}

/** With the access link: sets the password of the unverified administrator account and verifies it. */
export async function reclaimAdminAccountAction(_: AccountResult | null, formData: FormData): Promise<AccountResult> {
  try {
    const password = typeof formData.get('password') === 'string' ? (formData.get('password') as string) : ''
    const invalid = passwordError(password)
    if (invalid) return { ok: false, error: invalid }
    if (throttled(`reclaim:${await clientIp()}`, 10, TEN_MINUTES)) return { ok: false, error: 'Troppi tentativi. Riprova tra qualche minuto.' }
    const hash = await (await auth.$context).password.hash(password)
    return await reclaimAdminAccount(field(formData, 'token'), hash)
  } catch (error) {
    console.error('[bacheca] admin account reclaim failed:', error instanceof Error ? error.message : error)
    return { ok: false, error: GENERIC_ERROR }
  }
}

// ---------------------------------------------------------------------------
// Email verification after sign-in (public, but only with the right password)
// ---------------------------------------------------------------------------

export interface VerificationLinkResult extends AccountResult {
  /** The administrator account cannot be verified by link: it goes through the access link instead. */
  adminReclaim?: boolean
}

const WRONG_CREDENTIALS = 'Email o password non corrette.'

/**
 * Sends a fresh verification link to an unverified account, once its password is checked. Unlike a
 * send Better Auth starts itself, a failure here is reported: the caller already proved the password,
 * so saying that the email did not go out reveals nothing new. `oauthQuery` is the signed query of an
 * authorization in progress: the link then continues it through onboarding.
 *
 * Takes FormData, not an object: the dev server prints the arguments of every server function, and a
 * FormData prints as `{}`, so the password never reaches a log.
 */
export async function resendVerificationLink(formData: FormData): Promise<VerificationLinkResult> {
  try {
    const field = (name: string) => (typeof formData.get(name) === 'string' ? (formData.get(name) as string) : '')
    const email = normalizeEmail(field('email'))
    const password = field('password')
    const oauthQuery = field('oauthQuery') || null
    if (!email || !password) return { ok: false, error: WRONG_CREDENTIALS }
    if (throttled(`verify-ip:${await clientIp()}`, 10, TEN_MINUTES) || throttled(`verify-email:${email}`, 3, TEN_MINUTES)) {
      return { ok: false, error: 'Troppi invii in poco tempo. Riprova tra qualche minuto.' }
    }

    const ctx = await auth.$context
    const [row] = await db
      .select({ id: user.id, email: user.email, emailVerified: user.emailVerified, banned: user.banned, hash: account.password })
      .from(user)
      .innerJoin(account, and(eq(account.userId, user.id), eq(account.providerId, 'credential')))
      .where(eq(sql`lower(${user.email})`, email))
      .limit(1)
    if (!row?.hash) {
      await ctx.password.hash(password) // same cost as a real check
      return { ok: false, error: WRONG_CREDENTIALS }
    }
    if (!(await ctx.password.verify({ hash: row.hash, password }))) return { ok: false, error: WRONG_CREDENTIALS }
    if (row.banned) return { ok: false, error: 'Il tuo account è sospeso. Per informazioni contatta l’amministratore della bacheca.' }
    if (row.emailVerified) return { ok: false, error: 'Il tuo indirizzo è già confermato: accedi di nuovo.' }
    if (isAdminEmail(row.email) && !(await adminAccountCameFromInvite(row.id))) return { ok: false, adminReclaim: true }

    const signed = oauthQuery ? signedOAuthQuery(oauthQuery) : null
    const continuing = signed && (await verifyOAuthQueryParams(signed, ctx.secret)) ? signed : null
    const callbackURL = continuing ? `/onboarding?${continuing}` : '/onboarding'
    const token = await createEmailVerificationToken(ctx.secret, row.email, undefined, 60 * 60, { userId: row.id })
    const url = `${ctx.baseURL}/verify-email?token=${token}&callbackURL=${encodeURIComponent(callbackURL)}`
    try {
      await sendEmail(verificationEmail(row.email, url))
    } catch (error) {
      console.error('[bacheca] verification email failed:', error instanceof Error ? error.message : error)
      return { ok: false, error: 'Non siamo riusciti a inviare l’email di conferma. Riprova tra poco.' }
    }
    return { ok: true }
  } catch (error) {
    console.error('[bacheca] verification link failed:', error instanceof Error ? error.message : error)
    return { ok: false, error: GENERIC_ERROR }
  }
}

// ---------------------------------------------------------------------------
// Onboarding and profile
// ---------------------------------------------------------------------------

export interface HandleCheck {
  available: boolean
  message: string
}

function parseHandle(raw: string): string {
  return raw.trim().toLowerCase().replace(/^@/, '')
}

export async function checkHandle(raw: string): Promise<HandleCheck> {
  try {
    if (!(await getSessionUser())) return { available: false, message: 'Accedi per scegliere un handle.' }
    const handle = parseHandle(raw)
    if (!handle) return { available: false, message: PERSON_HANDLE_RULES }
    if (!isValidPersonHandle(handle)) {
      const wellFormed = /^[a-z][a-z0-9-]{1,23}$/.test(handle) && !handle.includes('--') && !handle.endsWith('-')
      return { available: false, message: wellFormed ? 'Questo nome è riservato.' : PERSON_HANDLE_RULES }
    }
    if (!(await isClaimableHandle(handle))) return { available: false, message: 'Questo nome è riservato.' }
    const [taken] = await db.select({ userId: profile.userId }).from(profile).where(eq(profile.handle, handle)).limit(1)
    return taken ? { available: false, message: 'Questo handle è già in uso.' } : { available: true, message: `@${handle} è disponibile.` }
  } catch (error) {
    console.error('[bacheca] handle check failed:', error)
    return { available: false, message: 'Impossibile verificare ora la disponibilità.' }
  }
}

type ProfileFields = { firstName: string; lastName: string; bio: string | null; links: ProfileLink[] }

function parseProfile(formData: FormData): { ok: true; value: ProfileFields } | { ok: false; error: string } {
  const firstName = field(formData, 'firstName')
  const lastName = field(formData, 'lastName')
  if (!firstName || !lastName) return { ok: false, error: 'Nome e cognome sono obbligatori.' }
  if (firstName.length > MAX_NAME || lastName.length > MAX_NAME) return { ok: false, error: `Nome e cognome possono avere al massimo ${MAX_NAME} caratteri.` }
  const bio = field(formData, 'bio')
  if (bio.length > MAX_BIO) return { ok: false, error: `La bio può avere al massimo ${MAX_BIO} caratteri.` }

  const labels = formData.getAll('linkLabel').map((v) => (typeof v === 'string' ? v.trim() : ''))
  const urls = formData.getAll('linkUrl').map((v) => (typeof v === 'string' ? v.trim() : ''))
  const links: ProfileLink[] = []
  for (let i = 0; i < Math.max(labels.length, urls.length); i++) {
    const label = labels[i] ?? ''
    const url = urls[i] ?? ''
    if (!label && !url) continue
    if (!label || !url) return { ok: false, error: 'Ogni link ha bisogno sia di un’etichetta sia di un indirizzo.' }
    if (label.length > MAX_LINK_LABEL) return { ok: false, error: `L’etichetta di un link può avere al massimo ${MAX_LINK_LABEL} caratteri.` }
    if (!isHttpUrl(url)) return { ok: false, error: `“${label}”: l’indirizzo deve iniziare con http:// o https://.` }
    links.push({ label, url })
  }
  if (links.length > MAX_LINKS) return { ok: false, error: `Puoi aggiungere al massimo ${MAX_LINKS} link.` }
  return { ok: true, value: { firstName, lastName, bio: bio || null, links } }
}

function isHttpUrl(value: string): boolean {
  if (value.length > MAX_URL) return false
  try {
    const url = new URL(value)
    return (url.protocol === 'http:' || url.protocol === 'https:') && Boolean(url.hostname)
  } catch {
    return false
  }
}

function isUniqueViolation(error: unknown): boolean {
  const err = error as { code?: unknown; cause?: { code?: unknown } } | null
  return (err?.code ?? err?.cause?.code) === '23505'
}

const HANDLE_TAKEN = 'Questo handle è già in uso: scegline un altro.'

/**
 * Completes the profile. A valid handle is the Board identity and never changes, so the form value
 * is ignored then. Without one (a new account, or a handle from before the current rules) the person
 * picks one here; a second tab that finishes after the first just saves the profile fields.
 */
export async function completeOnboarding(_: AccountResult | null, formData: FormData): Promise<AccountResult> {
  try {
    const me = await getSessionUser()
    if (!me) return { ok: false, error: 'La sessione è scaduta. Accedi di nuovo.' }
    const parsed = parseProfile(formData)
    if (!parsed.ok) return parsed
    const fields = parsed.value
    const now = new Date()
    let handle = me.handle

    if (handle) {
      await db
        .update(profile)
        .set({ ...fields, onboardedAt: sql`coalesce(${profile.onboardedAt}, ${now})` })
        .where(eq(profile.userId, me.userId))
    } else {
      const chosen = parseHandle(field(formData, 'handle'))
      if (!isValidPersonHandle(chosen) || !(await isClaimableHandle(chosen))) {
        return { ok: false, error: `Handle non valido. ${PERSON_HANDLE_RULES} Alcuni nomi sono riservati.` }
      }
      const inserted = await db
        .insert(profile)
        .values({ userId: me.userId, handle: chosen, ...fields, onboardedAt: now })
        .onConflictDoNothing()
        .returning({ handle: profile.handle })
      if (inserted.length > 0) {
        handle = chosen
      } else {
        // The conflict is either on the handle (someone else has it) or on our own row.
        const [mine] = await db.select({ handle: profile.handle }).from(profile).where(eq(profile.userId, me.userId)).limit(1)
        if (!mine) return { ok: false, error: HANDLE_TAKEN }
        if (isValidPersonHandle(mine.handle)) {
          // Another tab finished onboarding first: keep its handle, save these fields.
          handle = mine.handle
          await db.update(profile).set({ ...fields, onboardedAt: sql`coalesce(${profile.onboardedAt}, ${now})` }).where(eq(profile.userId, me.userId))
        } else {
          // A handle from before the current rules: replace it, only if it is still the one we saw.
          try {
            const replaced = await db
              .update(profile)
              .set({ handle: chosen, ...fields, onboardedAt: sql`coalesce(${profile.onboardedAt}, ${now})` })
              .where(and(eq(profile.userId, me.userId), eq(profile.handle, mine.handle)))
              .returning({ handle: profile.handle })
            if (replaced.length === 0) return { ok: false, error: 'Il profilo è cambiato nel frattempo: ricarica la pagina.' }
          } catch (error) {
            if (isUniqueViolation(error)) return { ok: false, error: HANDLE_TAKEN }
            throw error
          }
          handle = chosen
        }
      }
    }
    await db.update(user).set({ name: `${fields.firstName} ${fields.lastName}`, updatedAt: now }).where(eq(user.id, me.userId))
    // So that @handle resolves in mentions before this person's first message.
    if (handle) await ensureBoardActor(handle).catch((error) => console.error('[bacheca] board actor registration failed:', error instanceof Error ? error.message : error))
    return { ok: true }
  } catch (error) {
    console.error('[bacheca] onboarding failed:', error)
    return { ok: false, error: GENERIC_ERROR }
  }
}

export async function updateProfile(_: AccountResult | null, formData: FormData): Promise<AccountResult> {
  try {
    const me = await getSessionUser()
    if (!me?.handle || !me.onboarded) return { ok: false, error: 'Completa prima il tuo profilo.' }
    const parsed = parseProfile(formData)
    if (!parsed.ok) return parsed
    const fields = parsed.value
    await db.update(profile).set(fields).where(eq(profile.userId, me.userId))
    await db.update(user).set({ name: `${fields.firstName} ${fields.lastName}`, updatedAt: new Date() }).where(eq(user.id, me.userId))
    return { ok: true }
  } catch (error) {
    console.error('[bacheca] profile update failed:', error)
    return { ok: false, error: GENERIC_ERROR }
  }
}

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

async function getAdmin() {
  const me = await getSessionUser()
  return me?.isAdmin && me.onboarded ? me : null
}

const NOT_ALLOWED: AccountResult = { ok: false, error: 'Operazione riservata all’amministratore.' }

function fromInvite(result: InviteResult): AccountResult {
  return result.ok ? { ok: true } : { ok: false, error: result.error, refresh: result.refresh }
}

function inviteFailure(error: unknown): AccountResult {
  console.error('[bacheca] invite failed:', error instanceof Error ? error.message : error)
  return { ok: false, error: 'Operazione sugli inviti non riuscita, riprova.' }
}

export async function approveInviteRequest(requestId: string): Promise<AccountResult> {
  try {
    const me = await getAdmin()
    if (!me) return NOT_ALLOWED
    return fromInvite(await approveRequest(requestId, me.userId))
  } catch (error) {
    return inviteFailure(error)
  }
}

export async function rejectInviteRequest(requestId: string): Promise<AccountResult> {
  try {
    const me = await getAdmin()
    if (!me) return NOT_ALLOWED
    return fromInvite(await rejectRequest(requestId, me.userId))
  } catch (error) {
    console.error('[bacheca] reject request failed:', error)
    return { ok: false, error: GENERIC_ERROR }
  }
}

export async function sendDirectInvite(_: AccountResult | null, formData: FormData): Promise<AccountResult> {
  try {
    const me = await getAdmin()
    if (!me) return NOT_ALLOWED
    return fromInvite(await createInvite(field(formData, 'email'), { invitedBy: me.userId }))
  } catch (error) {
    return inviteFailure(error)
  }
}

/** Issues a fresh link for the same address; the older one stops working. */
export async function resendInviteAction(inviteId: string): Promise<AccountResult> {
  try {
    const me = await getAdmin()
    if (!me) return NOT_ALLOWED
    return fromInvite(await resendInvite(inviteId, me.userId))
  } catch (error) {
    return inviteFailure(error)
  }
}

export async function revokeInviteAction(inviteId: string): Promise<AccountResult> {
  try {
    if (!(await getAdmin())) return NOT_ALLOWED
    return fromInvite(await revokeInvite(inviteId))
  } catch (error) {
    console.error('[bacheca] revoke invite failed:', error)
    return { ok: false, error: GENERIC_ERROR }
  }
}

/**
 * Suspends or reactivates a member through the admin plugin, which also ends their sessions.
 * Suspending also takes back everything their agents hold (OAuth consents, access and refresh tokens,
 * schedules), so nothing keeps acting for them, now or after a reactivation. Running it again on a
 * suspended member retries that part.
 */
export async function setMemberSuspended(userId: string, suspended: boolean): Promise<AccountResult> {
  try {
    const me = await getAdmin()
    if (!me) return NOT_ALLOWED
    if (userId === me.userId) return { ok: false, error: 'Non puoi sospendere il tuo account.' }
    const [target] = await db.select({ role: user.role, banned: user.banned }).from(user).where(eq(user.id, userId)).limit(1)
    if (!target) return { ok: false, error: 'Utente non trovato.' }
    if (target.role === 'admin') return { ok: false, error: 'Non puoi sospendere un amministratore.' }
    const requestHeaders = await headers()
    if (!suspended) {
      await auth.api.unbanUser({ body: { userId }, headers: requestHeaders })
      return { ok: true }
    }
    if (!target.banned) await auth.api.banUser({ body: { userId, banReason: 'Sospeso dall’amministratore' }, headers: requestHeaders })
    try {
      await revokeAgentAccessForUser(userId)
    } catch (error) {
      console.error('[bacheca] agent access revocation failed:', error)
      return { ok: false, refresh: true, error: 'Account sospeso, ma la revoca degli accessi dei suoi agenti non è riuscita. Premi di nuovo «Sospendi» per riprovare.' }
    }
    return { ok: true }
  } catch (error) {
    console.error('[bacheca] suspend member failed:', error)
    return { ok: false, error: GENERIC_ERROR }
  }
}
