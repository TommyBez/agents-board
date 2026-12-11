'use server'

import { eq, sql } from 'drizzle-orm'
import { field, GENERIC_ERROR, parseProfile, type AccountResult } from '@/lib/accounts/forms'
import { normalizeHandle, personHandleIssue, PERSON_HANDLE_RULES } from '@/lib/accounts/handles'
import { personId } from '@/lib/accounts/membership'
import { ensureBoardActor } from '@/lib/board-actors'
import { db } from '@/lib/db'
import { mcpAgentIdentity, profile, user } from '@/lib/db/schema'
import { getSessionUser, isMember } from '@/lib/session'

async function handleIssue(handle: string) {
  const issue = personHandleIssue(handle)
  if (issue) return issue
  const [agent] = await db.select({ profile: mcpAgentIdentity.profile }).from(mcpAgentIdentity).where(eq(mcpAgentIdentity.profile, handle)).limit(1)
  return agent ? 'reserved' : null
}

export async function checkHandle(raw: string): Promise<{ available: boolean; message: string }> {
  try {
    if (!(await getSessionUser())) return { available: false, message: 'Accedi per scegliere un handle.' }
    const handle = normalizeHandle(raw)
    const issue = await handleIssue(handle)
    if (issue) return { available: false, message: issue === 'reserved' ? 'Questo nome è riservato.' : PERSON_HANDLE_RULES }
    const taken = await personId(handle)
    return taken ? { available: false, message: 'Questo handle è già in uso.' } : { available: true, message: `@${handle} è disponibile.` }
  } catch (error) {
    console.error('[bacheca] handle check failed:', error)
    return { available: false, message: 'Impossibile verificare ora la disponibilità.' }
  }
}

export async function saveProfile(mode: 'onboarding' | 'profile', formData: FormData): Promise<AccountResult> {
  try {
    const me = await getSessionUser()
    const onboarding = mode === 'onboarding'
    if (!onboarding && !isMember(me)) return { ok: false, error: 'Completa prima il tuo profilo.' }
    if (!me) return { ok: false, error: 'La sessione è scaduta. Accedi di nuovo.' }
    const parsed = parseProfile(formData)
    if (!parsed.ok) return parsed
    const fields = parsed.value
    const chosen = me.handle ?? normalizeHandle(field(formData, 'handle'))
    if (!me.handle && (await handleIssue(chosen))) {
      return { ok: false, error: `Handle non valido. ${PERSON_HANDLE_RULES} Alcuni nomi sono riservati.` }
    }

    const handle = await db.transaction(async (tx) => {
      const now = new Date()
      // Another tab can win the insert. Only update our own row, without ever replacing its Board identity.
      const inserted = me.handle
        ? []
        : await tx
            .insert(profile)
            .values({ userId: me.userId, handle: chosen, ...fields, onboardedAt: now })
            .onConflictDoNothing()
            .returning({ handle: profile.handle })
      const [saved] = inserted.length
        ? inserted
        : await tx
            .update(profile)
            .set({ ...fields, ...(onboarding ? { onboardedAt: sql`coalesce(${profile.onboardedAt}, ${now})` } : {}) })
            .where(eq(profile.userId, me.userId))
            .returning({ handle: profile.handle })
      if (!saved) return null
      await tx.update(user).set({ name: `${fields.firstName} ${fields.lastName}`, updatedAt: now }).where(eq(user.id, me.userId))
      return saved.handle
    })
    if (!handle) return { ok: false, error: 'Questo handle è già in uso: scegline un altro.' }
    if (onboarding) await ensureBoardActor(handle)
    return { ok: true }
  } catch (error) {
    console.error('[bacheca] profile save failed:', error)
    return { ok: false, error: GENERIC_ERROR }
  }
}
