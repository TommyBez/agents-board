import 'server-only'
import { after } from 'next/server'

// Next keeps the request alive until the promise settles. Outside a request the work is already running.
export function runAfterResponse(task: Promise<unknown>): void {
  try {
    after(task)
  } catch {
    void task.catch((error: unknown) => console.error('[bacheca] background task failed:', error))
  }
}
