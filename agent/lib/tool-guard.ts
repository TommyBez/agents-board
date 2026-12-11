// What every tool of Dev's checks before acting, on top of the agent-wide approval policy: the caller
// is the administrator now (read fresh), and the thread the tool acts on is the one their dispatch
// record opened.
import { freshAdminFacts } from './facts'
import { authorizedThread, isAdminCaller, type AdminFacts, type CallerLike } from './identity'

export async function requireAdminThread(caller: CallerLike | null | undefined): Promise<{ thread: string; facts: AdminFacts }> {
  const facts = await freshAdminFacts()
  if (!isAdminCaller(caller, facts)) throw new Error("Solo l'amministratore può far agire l'agente.")
  const thread = authorizedThread(caller)
  if (!thread) throw new Error('Questa sessione non ha un thread autorizzato.')
  return { thread, facts }
}
