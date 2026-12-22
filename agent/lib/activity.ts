import { isDevActorId } from '../../lib/agents'
import { failureMessage } from '../../lib/db/failure'
import { ACTIVITY_REPEAT_MS } from '../../lib/dev-agent/timing'
import { MAX_STATUS } from '../../lib/messages/typing'
import { devClient } from './board'
import type { Turn } from './session'

export const activityLabel = (action: string, subject: string): string => {
  const label = `${action} ${subject}`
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

const steps = new Map<string, ReturnType<typeof setInterval>>()

export const stopActivity = (step: string): void => {
  clearInterval(steps.get(step))
  steps.delete(step)
}

export const keepActivity = async (step: string, thread: string, status?: string): Promise<void> => {
  stopActivity(step)
  steps.set(
    step,
    setInterval(() => {
      void showActivity(thread, status)
    }, ACTIVITY_REPEAT_MS)
  )
  await showActivity(thread, status)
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
