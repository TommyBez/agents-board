'use server'

import { headers } from 'next/headers'
import { and, eq, gt, isNull, sql } from 'drizzle-orm'
import { auth } from '@/lib/auth'
import { db } from '@/lib/db'
import { invite, inviteRequest, profile, user, type ProfileLink } from '@/lib/db/schema'
import { getSessionUser } from '@/lib/session'
import { isClaimableHandle, isValidHandle } from '@/lib/chat'
import { approveRequest, createInvite, rejectRequest, requestInvite, revokeInvite } from '@/lib/invites'

export interface AccountResult {
  ok: boolean
  error?: string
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
// Invite requests (public)
// ---------------------------------------------------------------------------

// Per-IP sliding window kept in memory. It is per instance, so it only slows down a single
// client; the database cap below bounds the total regardless of how many instances run.
const REQUEST_WINDOW_MS = 10 * 60 * 1000
const REQUESTS_PER_IP = 5
const REQUESTS_PER_HOUR_GLOBAL = 50
const recentByIp = new Map<string, number[]>()

function throttled(ip: string): boolean {
  const now = Date.now()
  const recent = (recentByIp.get(ip) ?? []).filter((at) => now - at < REQUEST_WINDOW_MS)
  if (recentByIp.size > 10_000) recentByIp.clear()
  recent.push(now)
  recentByIp.set(ip, recent)
  return recent.length > REQUESTS_PER_IP
}

async function clientIp(): Promise<string> {
  const h = await headers()
  return h.get('x-real-ip') ?? h.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown'
}

export async function submitInviteRequest(_: AccountResult | null, formData: FormData): Promise<AccountResult> {
  try {
    // Honeypot: people never see this field, so anything in it is a bot. Answer as if it worked.
    if (field(formData, 'website')) return { ok: true }
    if (throttled(await clientIp())) return { ok: false, error: 'Troppe richieste in poco tempo. Riprova tra qualche minuto.' }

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
// Onboarding and profile
// ---------------------------------------------------------------------------

export interface HandleCheck {
  available: boolean
  message: string
}

const HANDLE_RULES = 'Da 2 a 24 caratteri: lettere minuscole, numeri e trattini, iniziando con una lettera.'

export async function checkHandle(raw: string): Promise<HandleCheck> {
  try {
    if (!(await getSessionUser())) return { available: false, message: 'Accedi per scegliere un handle.' }
    const handle = raw.trim().toLowerCase().replace(/^@/, '')
    if (!handle) return { available: false, message: HANDLE_RULES }
    if (!isValidHandle(handle)) return { available: false, message: /^[a-z][a-z0-9-]{1,23}$/.test(handle) && !handle.includes('--') ? 'Questo nome è riservato.' : HANDLE_RULES }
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

/**
 * Completes the profile. A user without a handle picks one here; a handle that already exists is
 * the Board identity and never changes, so the form value is ignored in that case.
 */
export async function completeOnboarding(_: AccountResult | null, formData: FormData): Promise<AccountResult> {
  try {
    const me = await getSessionUser()
    if (!me) return { ok: false, error: 'La sessione è scaduta. Accedi di nuovo.' }
    const parsed = parseProfile(formData)
    if (!parsed.ok) return parsed
    const fields = parsed.value
    const now = new Date()

    if (me.handle) {
      await db
        .update(profile)
        .set({ ...fields, onboardedAt: sql`coalesce(${profile.onboardedAt}, ${now})` })
        .where(eq(profile.userId, me.userId))
    } else {
      const handle = field(formData, 'handle').toLowerCase().replace(/^@/, '')
      if (!(await isClaimableHandle(handle))) return { ok: false, error: `Handle non valido. ${HANDLE_RULES} Alcuni nomi sono riservati.` }
      const inserted = await db
        .insert(profile)
        .values({ userId: me.userId, handle, ...fields, onboardedAt: now })
        .onConflictDoNothing()
        .returning({ handle: profile.handle })
      if (inserted.length === 0) return { ok: false, error: 'Questo handle è già in uso: scegline un altro.' }
    }
    await db.update(user).set({ name: `${fields.firstName} ${fields.lastName}`, updatedAt: now }).where(eq(user.id, me.userId))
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

function inviteError(error: unknown): AccountResult {
  if (error instanceof Error && /email|account/i.test(error.message)) return { ok: false, error: error.message }
  console.error('[bacheca] invite failed:', error)
  return { ok: false, error: 'Invio dell’invito non riuscito, riprova.' }
}

export async function approveInviteRequest(requestId: string): Promise<AccountResult> {
  try {
    const me = await getAdmin()
    if (!me) return NOT_ALLOWED
    return await approveRequest(requestId, me.userId)
  } catch (error) {
    return inviteError(error)
  }
}

export async function rejectInviteRequest(requestId: string): Promise<AccountResult> {
  try {
    const me = await getAdmin()
    if (!me) return NOT_ALLOWED
    return await rejectRequest(requestId, me.userId)
  } catch (error) {
    console.error('[bacheca] reject request failed:', error)
    return { ok: false, error: GENERIC_ERROR }
  }
}

export async function sendDirectInvite(_: AccountResult | null, formData: FormData): Promise<AccountResult> {
  try {
    const me = await getAdmin()
    if (!me) return NOT_ALLOWED
    await createInvite(field(formData, 'email'), { invitedBy: me.userId })
    return { ok: true }
  } catch (error) {
    return inviteError(error)
  }
}

/** Issues a fresh link for the same address; createInvite revokes the older unused one. */
export async function resendInvite(inviteId: string): Promise<AccountResult> {
  try {
    const me = await getAdmin()
    if (!me) return NOT_ALLOWED
    const [row] = await db
      .select({ email: invite.email, requestId: invite.requestId })
      .from(invite)
      .where(and(eq(invite.id, inviteId), isNull(invite.usedAt)))
      .limit(1)
    if (!row) return { ok: false, error: 'Invito non trovato o già usato.' }
    await createInvite(row.email, { invitedBy: me.userId, requestId: row.requestId })
    return { ok: true }
  } catch (error) {
    return inviteError(error)
  }
}

export async function revokeInviteAction(inviteId: string): Promise<AccountResult> {
  try {
    if (!(await getAdmin())) return NOT_ALLOWED
    return await revokeInvite(inviteId)
  } catch (error) {
    console.error('[bacheca] revoke invite failed:', error)
    return { ok: false, error: GENERIC_ERROR }
  }
}

/** Suspends or reactivates a member through the admin plugin, which also ends their sessions. */
export async function setMemberSuspended(userId: string, suspended: boolean): Promise<AccountResult> {
  try {
    const me = await getAdmin()
    if (!me) return NOT_ALLOWED
    if (userId === me.userId) return { ok: false, error: 'Non puoi sospendere il tuo account.' }
    const [target] = await db.select({ role: user.role }).from(user).where(eq(user.id, userId)).limit(1)
    if (!target) return { ok: false, error: 'Utente non trovato.' }
    if (target.role === 'admin') return { ok: false, error: 'Non puoi sospendere un amministratore.' }
    const requestHeaders = await headers()
    if (suspended) {
      await auth.api.banUser({ body: { userId, banReason: 'Sospeso dall’amministratore' }, headers: requestHeaders })
    } else {
      await auth.api.unbanUser({ body: { userId }, headers: requestHeaders })
    }
    return { ok: true }
  } catch (error) {
    console.error('[bacheca] suspend member failed:', error)
    return { ok: false, error: GENERIC_ERROR }
  }
}
