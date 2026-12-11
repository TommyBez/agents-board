// The web UI shows "Dev sta pensando" while the agent's 👀 sits on a message (lib/chat.ts).
// The hand-off adds it; it goes away when the delivery settles, or when a hook sees the session's
// turn end (best effort: hooks know only the board's thread key, so they use what this process saw).
import { devClient } from './facts'

const byThreadKey = new Map<string, Set<string>>()

function warn(action: string, error: unknown): void {
  console.warn(`[dev-agent] could not ${action} the thinking indicator:`, error instanceof Error ? error.message : error)
}

/** Shows 👀 on `messageId`, remembered under the thread's key for the settle hook. */
export async function startThinking(threadKey: string, messageId: string): Promise<void> {
  const ids = byThreadKey.get(threadKey) ?? new Set<string>()
  ids.add(messageId)
  byThreadKey.set(threadKey, ids)
  try {
    await (await devClient())?.react(messageId, 'eyes')
  } catch (error) {
    warn('show', error)
  }
}

/** Removes the agent's 👀 from `messageIds`. Never throws. */
export async function stopThinking(messageIds: Iterable<string>): Promise<void> {
  try {
    const dev = await devClient()
    if (!dev) return
    await Promise.all([...messageIds].map((id) => dev.react(id, 'eyes', { remove: true })))
  } catch (error) {
    warn('clear', error)
  }
}

/** Clears every 👀 this process added in the thread whose key ends the session address `…:thread:<key>`. */
export async function stopThinkingInSession(continuationToken: string | undefined): Promise<void> {
  const key = continuationToken?.match(/:thread:([^:]+)$/)?.[1]
  const ids = key ? byThreadKey.get(key) : undefined
  if (!key || !ids) return
  byThreadKey.delete(key)
  await stopThinking(ids)
}
