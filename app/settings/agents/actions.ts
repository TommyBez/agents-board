'use server'

import { revalidatePath } from 'next/cache'

import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import type { ActionResult } from '@/lib/action-result'
import { beginCheck } from '@/lib/connections/receipt'
import { cancelWatch } from '@/lib/mcp/events/watches'
import { deleteIdentity } from '@/lib/mcp/identity'
import { revokeAgentAccess } from '@/lib/mcp/revocation'
import { runAction } from '@/lib/run-action'
import { demand } from '@/lib/user-error'

const INCOMPLETE = 'Operazione incompleta. Riprova per fermare anche i messaggi programmati.'

const changeAgents = async (id: string, change: (userId: string, id: string) => Promise<void>, failure?: string): Promise<ActionResult> =>
  await runAction(
    'account',
    async (me) => {
      demand(typeof id === 'string' && id !== '', 'Richiesta non valida.')
      await change(me.userId, id)
      revalidatePath(ACCOUNT_PATHS.agents)
      return { ok: true }
    },
    failure
  )

export const revokeClient = async (clientId: string): Promise<ActionResult> =>
  await changeAgents(
    clientId,
    async (userId, id) => {
      await revokeAgentAccess({ userId, clientId: id })
    },
    INCOMPLETE
  )

export const deleteAgentIdentity = async (profile: string): Promise<ActionResult> =>
  await changeAgents(
    profile,
    async (userId, id) => {
      demand(await deleteIdentity(userId, id), 'Questa identità non esiste più.')
    },
    INCOMPLETE
  )

export const stopWatch = async (id: string): Promise<ActionResult> =>
  await changeAgents(id, async (userId, watch) => {
    demand(await cancelWatch(userId, watch), 'Sottoscrizione non disponibile.')
  })

export const checkReceipt = async (clientId: string): Promise<ActionResult> =>
  await changeAgents(clientId, async (userId, client) => {
    demand(await beginCheck(userId, client), 'Verifica che lo spazio e il collegamento siano attivi. Poi riprova.')
  })
