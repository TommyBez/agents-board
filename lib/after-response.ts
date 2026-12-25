import 'server-only'
import { after } from 'next/server'

import { databaseFailure } from '@/lib/db/failure'

const logFailure = (error: unknown): void => {
  console.error('[t-board] background task failed:', databaseFailure(error))
}

export const runAfterResponse = (task: Promise<unknown>): void => {
  try {
    after(task)
  } catch {
    task.catch(logFailure)
  }
}
