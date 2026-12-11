// What every tool of Dev's checks before acting, on top of the agent-wide approval policy: the caller
// is the administrator now (read fresh), the thread the tool acts on is the one their dispatch
// record opened, and its channel hasn't been archived since.
import { isChannelArchived } from '../../lib/dev-agent/records'
import { requireDatabase } from './db'
import { freshAdminFacts } from './facts'
import { attribute, authorizedThread, isAdminCaller, type AdminFacts, type CallerLike } from './identity'

export async function requireAdminThread(caller: CallerLike | null | undefined): Promise<{ thread: string; facts: AdminFacts }> {
  const facts = await freshAdminFacts()
  if (!isAdminCaller(caller, facts)) throw new Error("Solo l'amministratore può far agire l'agente.")
  const thread = authorizedThread(caller)
  const channel = attribute(caller, 'channel')
  if (!thread || !channel) throw new Error('Questa sessione non ha un thread autorizzato.')
  if (await isChannelArchived(await requireDatabase(), channel)) throw new Error(`#${channel} è stato archiviato.`)
  return { thread, facts }
}
