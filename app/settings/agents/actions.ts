'use server'

import { revalidatePath } from 'next/cache'
import type { AccountResult } from '@/lib/accounts/forms'
import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import { beginCheck } from '@/lib/spaces/receipts'
import { cancelWatch } from '@/lib/mcp/events/watches'
import { deleteIdentity } from '@/lib/mcp/identity'
import { revokeAgentAccess } from '@/lib/mcp/revocation'
import { getSessionMember, type SessionMember } from '@/lib/session'

async function disconnect(id: unknown, run: (member: SessionMember, id: string) => Promise<AccountResult>): Promise<AccountResult> {
  const member = await getSessionMember()
  if (!member) return { ok: false, error: 'Accedi di nuovo per gestire gli agenti.' }
  if (typeof id !== 'string' || !id) return { ok: false, error: 'Richiesta non valida.' }
  try {
    const result = await run(member, id)
    if (result.ok) revalidatePath(ACCOUNT_PATHS.agents)
    return result
  } catch (error) {
    console.error('[t-board] disconnecting agent failed:', error)
    return { ok: false, error: 'Operazione incompleta. Riprova per fermare anche i messaggi programmati.' }
  }
}

export async function revokeClient(clientId: string): Promise<AccountResult> {
  return disconnect(clientId, async (member, id) => {
    await revokeAgentAccess({ userId: member.userId, clientId: id })
    return { ok: true }
  })
}

export async function deleteAgentIdentity(profile: string): Promise<AccountResult> {
  return disconnect(profile, async (member, id) =>
    (await deleteIdentity(member.userId, id)) ? { ok: true } : { ok: false, error: 'Questa identità non esiste più.' },
  )
}

export async function stopWatch(id: string): Promise<AccountResult> {
  const member = await getSessionMember()
  if (!member || typeof id !== 'string') return { ok: false, error: 'Richiesta non valida.' }
  if (!(await cancelWatch(member.userId, id))) return { ok: false, error: 'Sottoscrizione non disponibile.' }
  revalidatePath(ACCOUNT_PATHS.agents)
  return { ok: true }
}

export async function checkReceipt(clientId: string): Promise<AccountResult> {
  const member = await getSessionMember()
  if (!member || typeof clientId !== 'string' || !clientId) return { ok: false, error: 'Accedi di nuovo per verificare la connessione.' }
  if (!(await beginCheck(member.userId, clientId)))
    return { ok: false, error: 'Verifica che lo spazio e il collegamento siano attivi. Poi riprova.' }
  revalidatePath(ACCOUNT_PATHS.agents)
  return { ok: true }
}
