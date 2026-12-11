// The web UI shows "Dev sta pensando" while the agent's 👀 sits on a message (lib/chat.ts). The
// hand-off adds it and records which message carries it on the dispatch record; whichever process
// sees the turn end takes it off, and the recovery schedule clears any a crash left behind.
import { setThinking, takeThinking } from '../../lib/dev-agent/records'
import { database } from './db'
import { devClient } from './facts'

/** Indicators older than this are stale whatever the turn is doing. */
export const STALE_THINKING_MS = 20 * 60 * 1000

function warn(action: string, error: unknown): void {
  console.warn(`[dev-agent] could not ${action} the thinking indicator:`, error instanceof Error ? error.message : error)
}

/** Shows 👀 on `messageId` for the dispatch. Never throws. */
export async function startThinking(dispatchId: string, messageId: string): Promise<void> {
  try {
    const db = await database()
    if (db) await setThinking(db, dispatchId, messageId)
    await (await devClient())?.react(messageId, 'eyes')
  } catch (error) {
    warn('show', error)
  }
}

async function clear(ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return
  const dev = await devClient()
  if (!dev) return
  await Promise.all(ids.map((id) => dev.react(id, 'eyes', { remove: true }).catch((error: unknown) => warn('clear', error))))
}

/** Clears the indicators of a thread whose turn ended. Never throws. */
export async function stopThinking(threadId: string): Promise<void> {
  try {
    const db = await database()
    if (db) await clear(await takeThinking(db, { threadId }))
  } catch (error) {
    warn('clear', error)
  }
}

/** Clears indicators a crashed or cold-started process left behind. Never throws. */
export async function clearStaleThinking(): Promise<void> {
  try {
    const db = await database()
    if (db) await clear(await takeThinking(db, { olderThanMs: STALE_THINKING_MS }))
  } catch (error) {
    warn('clear', error)
  }
}
