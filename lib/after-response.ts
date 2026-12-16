import 'server-only'
import { after } from 'next/server'

export function runAfterResponse(task: Promise<unknown>): void {
  try {
    after(task)
  } catch {
    void task.catch((error: unknown) => console.error('[t-board] background task failed:', error))
  }
}
