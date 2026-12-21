import type { Database } from '../../lib/db/database'
import { failureMessage } from '../../lib/db/failure'
import { THINKING_REACTION } from '../../lib/dev-agent/identity'
import { clearIndicator, pendingIndicators, setThinking } from '../../lib/dev-agent/records'
import type { AttemptRef } from '../../lib/dev-agent/records'
import { devClient } from './board'
import { database } from './db'

const warn = (action: string, error: unknown): void => {
  console.warn(`[dev-agent] could not ${action} the thinking indicator:`, failureMessage(error))
}

export const startThinking = async (db: Database, dispatch: AttemptRef, messageId: string): Promise<boolean> => {
  if (!(await setThinking(db, dispatch, messageId))) {
    return false
  }
  try {
    const dev = await devClient()
    await dev.react(messageId, THINKING_REACTION)
  } catch (error) {
    warn('show', error)
  }
  return true
}

export const stopThinking = async (scope: AttemptRef | { olderThanMs: number }): Promise<void> => {
  try {
    const db = await database()
    const pending = await pendingIndicators(db, scope)
    if (!pending.length) {
      return
    }
    const dev = await devClient()
    await Promise.all(
      pending.map(async (indicator) => {
        try {
          await dev.react(indicator.messageId, THINKING_REACTION, { remove: true })
          await clearIndicator(db, indicator)
        } catch (error) {
          warn('clear', error)
        }
      })
    )
  } catch (error) {
    warn('clear', error)
  }
}
