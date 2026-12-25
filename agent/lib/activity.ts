import path from 'node:path'

import { isDevActorId } from '../../lib/agents'
import { MAX_STATUS } from '../../lib/messages/typing'
import { bestEffort } from './board'
import type { Turn } from './session'

export const activityLabel = (action: string, file: string): string => {
  const label = `${action} ${path.basename(file)}`
  return label.length > MAX_STATUS ? `${label.slice(0, MAX_STATUS - 1)}…` : label
}

export const showActivity = async (thread: string, status?: string): Promise<void> => {
  await bestEffort('could not show the activity', async (dev) => await dev.typing(thread, status?.slice(0, MAX_STATUS)))
}

export const hideActivity = async ({ thread, channel }: Turn): Promise<void> => {
  await bestEffort('could not hide the activity', async (dev) => {
    const active = await dev.listTyping({ channel })
    if (active.some((item) => item.thread === thread && isDevActorId(item.actor.id))) {
      await dev.typing(thread, undefined, { lease: 1 })
    }
  })
}
