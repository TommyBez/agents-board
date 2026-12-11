import { channelVisibility } from '../../lib/channels/visibility'
import { requireDatabase } from './db'
import { freshAdminFacts } from './facts'
import { authorizedTurn, isAdminCaller, type CallerLike } from './identity'

// The channel can be archived or the administrator removed while a tool is waiting for approval.
export async function requireAdminThread(caller: CallerLike | null | undefined) {
  const facts = await freshAdminFacts()
  if (!isAdminCaller(caller, facts)) throw new Error("Solo l'amministratore può far agire l'agente.")
  const turn = authorizedTurn(caller)
  if (!turn) throw new Error('Questa sessione non ha un thread autorizzato.')
  const visibility = await channelVisibility(await requireDatabase(), turn.channel, facts.adminUserId)
  if (visibility === 'archived') throw new Error(`#${turn.channel} è stato archiviato.`)
  if (visibility === 'forbidden') throw new Error("L'amministratore non ha più accesso a questo canale.")
  return { ...turn, facts }
}
