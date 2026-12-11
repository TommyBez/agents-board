import type { Queryable } from '../../lib/db/queryable'
import { THINKING_REACTION } from '../../lib/dev-agent/authority'
import { clearIndicator, pendingIndicators, setThinking, type AttemptRef } from '../../lib/dev-agent/records'
import { requireDatabase } from './db'
import { devClient } from './facts'

const STALE_THINKING_MS = 20 * 60 * 1000

function warn(action: string, error: unknown): void {
  console.warn(`[dev-agent] could not ${action} the thinking indicator:`, error instanceof Error ? error.message : error)
}

export async function startThinking(db: Queryable, dispatch: AttemptRef, messageId: string): Promise<boolean> {
  if (!(await setThinking(db, dispatch, messageId))) return false
  try {
    await (await devClient()).react(messageId, THINKING_REACTION)
  } catch (error) {
    warn('show', error)
  }
  return true
}

export async function stopThinking(dispatch: AttemptRef | 'stale'): Promise<void> {
  try {
    const scope = dispatch === 'stale' ? { olderThanMs: STALE_THINKING_MS } : dispatch
    const db = await requireDatabase()
    const pending = await pendingIndicators(db, scope)
    if (!pending.length) return
    const dev = await devClient()
    await Promise.all(pending.map(async (indicator) => {
      try {
        await dev.react(indicator.messageId, THINKING_REACTION, { remove: true })
        await clearIndicator(db, indicator)
      } catch (error) {
        warn('clear', error)
      }
    }))
  } catch (error) {
    warn('clear', error)
  }
}
