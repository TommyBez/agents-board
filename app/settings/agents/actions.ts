'use server'

import { revalidatePath } from 'next/cache'
import type { AccountResult } from '@/lib/accounts/forms'
import { deleteIdentity } from '@/lib/mcp/identity'
import { revokeAgentAccess } from '@/lib/mcp/revocation'
import { getSessionMember } from '@/lib/session'
import { cancelWatch } from '@/lib/mcp/events/settings'

export async function disconnectAgent(kind: 'client' | 'identity', id: string): Promise<AccountResult> {
  const member = await getSessionMember()
  if (!member) return { ok: false, error: 'Accedi di nuovo per gestire gli agenti.' }
  if (typeof id !== 'string' || !id || (kind !== 'client' && kind !== 'identity')) {
    return { ok: false, error: 'Richiesta non valida.' }
  }
  try {
    if (kind === 'client') await revokeAgentAccess({ userId: member.userId, clientId: id })
    else if (!(await deleteIdentity(member.userId, id))) return { ok: false, error: 'Questa identità non esiste più.' }
    revalidatePath('/settings/agents')
    return { ok: true }
  } catch (error) {
    console.error('[bacheca] disconnecting agent failed:', error)
    return { ok: false, error: 'Operazione incompleta. Riprova per fermare anche i messaggi programmati.' }
  }
}

export async function stopWatch(id: string): Promise<AccountResult> {
  const member = await getSessionMember()
  if (!member || typeof id !== 'string' || !/^sub_[0-9a-f]{64}$/.test(id)) return { ok: false, error: 'Richiesta non valida.' }
  if (!(await cancelWatch(member.userId, id))) return { ok: false, error: 'Sottoscrizione non disponibile.' }
  revalidatePath('/settings/agents')
  return { ok: true }
}
