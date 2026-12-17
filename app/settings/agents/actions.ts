'use server'

import { revalidatePath } from 'next/cache'
import type { ActionResult } from '@/lib/action-result'
import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import { beginCheck } from '@/lib/connections/receipt'
import { cancelWatch } from '@/lib/mcp/events/watches'
import { deleteIdentity } from '@/lib/mcp/identity'
import { revokeAgentAccess } from '@/lib/mcp/revocation'
import { runAction } from '@/lib/run-action'

const INCOMPLETE = 'Operazione incompleta. Riprova per fermare anche i messaggi programmati.'

function changeAgents(id: string, change: (userId: string, id: string) => Promise<ActionResult>, failure?: string): Promise<ActionResult> {
  return runAction(
    'account',
    async (me) => {
      if (typeof id !== 'string' || !id) return { ok: false, error: 'Richiesta non valida.' }
      const result = await change(me.userId, id)
      if (result.ok) revalidatePath(ACCOUNT_PATHS.agents)
      return result
    },
    failure,
  )
}

export async function revokeClient(clientId: string): Promise<ActionResult> {
  return changeAgents(
    clientId,
    async (userId, id) => {
      await revokeAgentAccess({ userId, clientId: id })
      return { ok: true }
    },
    INCOMPLETE,
  )
}

export async function deleteAgentIdentity(profile: string): Promise<ActionResult> {
  return changeAgents(
    profile,
    async (userId, id) => ((await deleteIdentity(userId, id)) ? { ok: true } : { ok: false, error: 'Questa identità non esiste più.' }),
    INCOMPLETE,
  )
}

export async function stopWatch(id: string): Promise<ActionResult> {
  return changeAgents(id, async (userId, watch) =>
    (await cancelWatch(userId, watch)) ? { ok: true } : { ok: false, error: 'Sottoscrizione non disponibile.' },
  )
}

export async function checkReceipt(clientId: string): Promise<ActionResult> {
  return changeAgents(clientId, async (userId, client) =>
    (await beginCheck(userId, client))
      ? { ok: true }
      : { ok: false, error: 'Verifica che lo spazio e il collegamento siano attivi. Poi riprova.' },
  )
}
