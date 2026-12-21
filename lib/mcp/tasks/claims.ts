import 'server-only'
import type { MessageView } from '@vercel/board'

import { asBoardError } from '@/lib/board/errors'
import { claimTask } from '@/lib/tasks/commands'
import { mayClaim, taskAssignee } from '@/lib/tasks/policy'
import { taskQueuePage } from '@/lib/tasks/queue'

import type { Caller } from '../context'
import { ToolError } from '../errors'
import { callerActor, readTaskRoot } from './access'

const CLAIM_SCAN_PAGES = 10
const CLAIM_PAGE = 50
const CLAIM_ATTEMPTS = 10
const LOST_RACES = new Set(['task_claimed', 'task_assigned', 'task_waiting', 'task_blocked', 'task_finished'])

export const claimInfo = (until: string, epoch: number) => {
  const seconds = Math.max(0, Math.round((new Date(until).getTime() - Date.now()) / 1000))
  return { until, epoch, renewWithinSeconds: Math.floor(seconds * 0.6) }
}

const candidatesFor = async (caller: Caller, channel: string, label?: string) => {
  const actor = callerActor(caller)
  const direct = await taskQueuePage(
    caller.board,
    {
      channel,
      state: 'ready',
      label: label ? [label] : undefined,
      limit: CLAIM_ATTEMPTS,
    },
    caller.identity.profile
  )
  const roots = direct.tasks.filter(({ message }) => mayClaim(actor, message)).map(({ message }) => message)
  if (roots.length) {
    return { roots, ready: direct.tasks.length, exhausted: !direct.next }
  }

  const open: MessageView[] = []
  let ready = 0
  let after: string | undefined
  let exhausted = false
  for (let page = 0; page < CLAIM_SCAN_PAGES && open.length < CLAIM_ATTEMPTS; page += 1) {
    const { tasks, next } = await taskQueuePage(caller.board, {
      channel,
      state: 'ready',
      label: label ? [label] : undefined,
      limit: CLAIM_PAGE,
      after,
    })
    ready += tasks.length
    for (const { message } of tasks) {
      if (!taskAssignee(message) && open.length < CLAIM_ATTEMPTS) {
        open.push(message)
      }
    }
    if (!next) {
      exhausted = true
      break
    }
    after = next
  }
  return { roots: open, ready, exhausted }
}

const nothingClaimed = ({ roots, ready, exhausted }: Awaited<ReturnType<typeof candidatesFor>>) => {
  if (roots.length) {
    return 'contention'
  }
  if (!exhausted) {
    return 'scan_limit'
  }
  return ready === 0 ? 'queue_empty' : 'none_for_you'
}

export const claimNext = async (caller: Caller, input: { id?: string; channel?: string; label?: string; lease: number }) => {
  const { id, channel, label, lease } = input
  const actor = callerActor(caller)
  const claim = async (root: MessageView) => ({ claimed: true as const, claim: await claimTask(actor, root, lease) })
  if (id) {
    return claim(await readTaskRoot(caller, id))
  }
  if (!channel) {
    throw new ToolError('invalid_request', 'Pass a task id or a channel.')
  }
  const candidates = await candidatesFor(caller, caller.channel(channel), label)
  for (const candidate of candidates.roots) {
    try {
      return await claim(candidate)
    } catch (error) {
      const board = asBoardError(error)
      if (!board || !LOST_RACES.has(board.code)) {
        throw error
      }
    }
  }
  return { claimed: false as const, task: null, reason: nothingClaimed(candidates), readyLookedAt: candidates.ready }
}
