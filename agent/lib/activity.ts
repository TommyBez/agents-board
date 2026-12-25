import path from 'node:path'

import { isDevActorId } from '../../lib/agents'
import { failureMessage } from '../../lib/db/failure'
import { MAX_STATUS } from '../../lib/messages/typing'
import { devClient } from './board'
import type { Turn } from './session'

export const activityLabel = (action: string, file: string): string => {
  const label = `${action} ${path.basename(file)}`
  return label.length > MAX_STATUS ? `${label.slice(0, MAX_STATUS - 1)}…` : label
}

export const showActivity = async (thread: string, status?: string): Promise<void> => {
  try {
    const dev = await devClient()
    await dev.typing(thread, status?.slice(0, MAX_STATUS))
  } catch (error) {
    console.warn('[dev-agent] could not show the activity:', failureMessage(error))
  }
}

export const hideActivity = async ({ thread, channel }: Turn): Promise<void> => {
  try {
    const dev = await devClient()
    const active = await dev.listTyping({ channel })
    if (active.some((item) => item.thread === thread && isDevActorId(item.actor.id))) {
      await dev.typing(thread, undefined, { lease: 1 })
    }
  } catch (error) {
    console.warn('[dev-agent] could not hide the activity:', failureMessage(error))
  }
}
