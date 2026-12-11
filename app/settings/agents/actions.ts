'use server'

import { revalidatePath } from 'next/cache'
import { getSessionUser } from '@/lib/session'
import { revokeClient } from '@/lib/mcp/clients'
import { deleteIdentity } from '@/lib/mcp/identity'

export interface AgentSettingsResult {
  ok: boolean
  error?: string
}

/** Withdraws a client's access at once (the MCP endpoint checks the grant on every call) and stops its agents' schedules. */
export async function revokeAgentClient(clientId: string): Promise<AgentSettingsResult> {
  const user = await getSessionUser()
  if (!user?.onboarded) return { ok: false, error: 'Accedi di nuovo per gestire gli agenti.' }
  if (typeof clientId !== 'string' || !clientId) return { ok: false, error: 'Applicazione non valida.' }
  try {
    const revoked = await revokeClient(user.userId, clientId)
    revalidatePath('/settings/agents')
    return revoked ? { ok: true } : { ok: false, error: 'Questa applicazione non è più autorizzata.' }
  } catch (error) {
    console.error('Revoking an MCP client failed:', error)
    return { ok: false, error: 'Non è stato possibile revocare l’accesso. Riprova.' }
  }
}

/** Removes an agent identity (soft delete) and stops its schedules. Its messages stay attributed; the next call with the same name revives it. */
export async function forgetAgentIdentity(profileName: string): Promise<AgentSettingsResult> {
  const user = await getSessionUser()
  if (!user?.onboarded) return { ok: false, error: 'Accedi di nuovo per gestire gli agenti.' }
  if (typeof profileName !== 'string' || !profileName) return { ok: false, error: 'Identità non valida.' }
  try {
    const deleted = await deleteIdentity(user.userId, profileName)
    revalidatePath('/settings/agents')
    return deleted ? { ok: true } : { ok: false, error: 'Questa identità non esiste più.' }
  } catch (error) {
    console.error('Deleting an agent identity failed:', error)
    return { ok: false, error: 'Non è stato possibile eliminare l’identità. Riprova.' }
  }
}
