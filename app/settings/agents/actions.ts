'use server'

import { revalidatePath } from 'next/cache'

import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import type { ActionResult } from '@/lib/action-result'
import type { SpaceAccess } from '@/lib/connections/choice'
import { setConnectionSpaceAccess, spaceAccessSchema } from '@/lib/connections/consent'
import { cancelWatch } from '@/lib/mcp/events/watches'
import { deleteIdentity } from '@/lib/mcp/identity'
import { revokeAgentAccess } from '@/lib/mcp/revocation'
import { runAction } from '@/lib/run-action'
import { SPACES } from '@/lib/spaces/routes'

const INCOMPLETE = 'Operazione incompleta. Riprova per fermare anche i messaggi programmati.'

const changeAgents = async (
  id: string,
  change: (userId: string, id: string) => Promise<ActionResult>,
  failure?: string
): Promise<ActionResult> =>
  await runAction(
    'account',
    async (me) => {
      if (typeof id !== 'string' || !id) {
        return { ok: false, error: 'Richiesta non valida.' }
      }
      const result = await change(me.userId, id)
      if (result.ok) {
        revalidatePath(ACCOUNT_PATHS.agents)
        revalidatePath(SPACES, 'layout')
      }
      return result
    },
    failure
  )

export const revokeClient = async (clientId: string): Promise<ActionResult> =>
  await changeAgents(
    clientId,
    async (userId, id) => {
      await revokeAgentAccess({ userId, clientId: id })
      return { ok: true }
    },
    INCOMPLETE
  )

export const updateSpaceAccess = async (clientId: string, spaceId: string, access: SpaceAccess): Promise<ActionResult> =>
  await runAction(
    'account',
    async (me) => {
      const parsed = spaceAccessSchema.safeParse(access)
      if (typeof clientId !== 'string' || !clientId || typeof spaceId !== 'string' || !spaceId || !parsed.success) {
        return { ok: false, error: 'Richiesta non valida.' }
      }
      const result = await setConnectionSpaceAccess(me.userId, clientId, spaceId, parsed.data)
      revalidatePath(ACCOUNT_PATHS.agents)
      revalidatePath(SPACES, 'layout')
      return result
    },
    INCOMPLETE
  )

export const deleteAgentIdentity = async (profile: string): Promise<ActionResult> =>
  await changeAgents(
    profile,
    async (userId, id) => ((await deleteIdentity(userId, id)) ? { ok: true } : { ok: false, error: 'Questa identità non esiste più.' }),
    INCOMPLETE
  )

export const stopWatch = async (id: string): Promise<ActionResult> =>
  await changeAgents(id, async (userId, watch) =>
    (await cancelWatch(userId, watch)) ? { ok: true } : { ok: false, error: 'Sottoscrizione non disponibile.' }
  )
