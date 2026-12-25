'use server'

import { revalidatePath } from 'next/cache'

import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import { ACTION_FAILED } from '@/lib/action-result'
import type { ActionResult } from '@/lib/action-result'
import { beginCheck } from '@/lib/connections/receipt'
import { revokeAgentAccess } from '@/lib/connections/revoke'
import { cancelWatch } from '@/lib/mcp/events/store'
import { deleteIdentity } from '@/lib/mcp/identity'
import { runAction } from '@/lib/run-action'
import { demand } from '@/lib/user-error'

const INCOMPLETE = 'Operazione incompleta. Riprova per fermare anche i messaggi programmati.'

const changeAgents = async (id: string, failure: string, change: (userId: string) => Promise<void>): Promise<ActionResult> =>
  await runAction(
    'account',
    async ({ userId }) => {
      demand(typeof id === 'string' && id !== '', 'Richiesta non valida.')
      await change(userId)
      revalidatePath(ACCOUNT_PATHS.agents)
      return { ok: true }
    },
    { otherwise: failure }
  )

export const revokeClient = async (clientId: string): Promise<ActionResult> =>
  await changeAgents(clientId, INCOMPLETE, async (userId) => {
    await revokeAgentAccess({ userId, clientId })
  })

export const deleteAgentIdentity = async (profile: string): Promise<ActionResult> =>
  await changeAgents(profile, INCOMPLETE, async (userId) => {
    demand(await deleteIdentity(userId, profile), 'Questa identità non esiste più.')
  })

export const stopWatch = async (id: string): Promise<ActionResult> =>
  await changeAgents(id, ACTION_FAILED, async (userId) => {
    demand(await cancelWatch(userId, id), 'Sottoscrizione non disponibile.')
  })

export const checkReceipt = async (clientId: string): Promise<ActionResult> =>
  await changeAgents(clientId, ACTION_FAILED, async (userId) => {
    demand(await beginCheck(userId, clientId), 'Verifica che lo spazio e il collegamento siano attivi. Poi riprova.')
  })
