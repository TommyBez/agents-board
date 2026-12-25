import 'server-only'
import type { ClaimedTask, MessageView } from '@vercel/board'

import { asBoardError } from '@/lib/board/errors'
import { collectPages } from '@/lib/board/pages'
import { claimTask } from '@/lib/tasks/commands'
import { taskAssignee } from '@/lib/tasks/policy'
import { taskQueuePage } from '@/lib/tasks/queue'

import type { Caller } from '../context'
import { ToolError } from '../errors'
import { readTaskRoot } from './access'

const CLAIM_SCAN_PAGES = 10
const CLAIM_PAGE = 50
const CLAIM_ATTEMPTS = 10
const LOST_RACES = new Set(['task_claimed', 'task_assigned', 'task_waiting', 'task_blocked', 'task_finished'])

export const claimInfo = (until: string, epoch: number) => {
  const seconds = Math.max(0, Math.round((new Date(until).getTime() - Date.now()) / 1000))
  return { until, epoch, renewWithinSeconds: Math.floor(seconds * 0.6) }
}

const candidatesFor = async (caller: Caller, channel: string, key?: string) => {
  const queue = { channel, state: 'ready' as const, label: key === undefined || key === '' ? undefined : [key] }
  const mine = await taskQueuePage(caller.board, { ...queue, limit: CLAIM_ATTEMPTS }, caller.profile)
  if (mine.tasks.length) {
    return { roots: mine.tasks.map(({ message }) => message), ready: mine.tasks.length, exhausted: mine.next === null }
  }

  let ready = 0
  const { items, next } = await collectPages(
    async (after) => {
      const page = await taskQueuePage(caller.board, { ...queue, limit: CLAIM_PAGE, after })
      ready += page.tasks.length
      const unassigned = page.tasks.filter(({ message }) => taskAssignee(message) === null).map(({ message }) => message)
      return { items: unassigned, cursor: page.next }
    },
    { maxItems: CLAIM_ATTEMPTS, maxPages: CLAIM_SCAN_PAGES }
  )
  return { roots: items.slice(0, CLAIM_ATTEMPTS), ready, exhausted: next === null }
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

const firstClaimed = async (caller: Caller, roots: MessageView[], lease: number): Promise<ClaimedTask | null> => {
  const root = roots.at(0)
  if (!root) {
    return null
  }
  try {
    return await claimTask(caller, root, lease)
  } catch (error) {
    const board = asBoardError(error)
    if (!board || !LOST_RACES.has(board.code)) {
      throw error
    }
  }
  return await firstClaimed(caller, roots.slice(1), lease)
}

export const claimNext = async (caller: Caller, input: { id?: string; channel?: string; label?: string; lease: number }) => {
  const { id, channel, label, lease } = input
  if (id !== undefined) {
    return { claim: await claimTask(caller, await readTaskRoot(caller, id), lease) }
  }
  if (channel === undefined) {
    throw new ToolError('invalid_request', 'Pass a task id or a channel.')
  }
  const candidates = await candidatesFor(caller, caller.channel(channel), label)
  const claim = await firstClaimed(caller, candidates.roots, lease)
  return { claim, reason: nothingClaimed(candidates), readyLookedAt: candidates.ready }
}
