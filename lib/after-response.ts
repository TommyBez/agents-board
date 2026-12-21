import 'server-only'
import { after } from 'next/server'

import { databaseFailure } from '@/lib/db/failure'

const logFailure = async (task: Promise<unknown>): Promise<void> => {
  try {
    await task
  } catch (error) {
    console.error('[t-board] background task failed:', databaseFailure(error))
  }
}

export const runAfterResponse = (task: Promise<unknown>): void => {
  try {
    after(task)
  } catch {
    void logFailure(task)
  }
}
