import 'server-only'
import type { ThreadSummaryView } from '@vercel/board'

import { asBoardError } from '@/lib/board/errors'
import { collectPages } from '@/lib/board/pages'
import { claimTask } from '@/lib/tasks/commands'
import { isTaskRoot, taskPermissions } from '@/lib/tasks/permissions'
import type { TaskRoot } from '@/lib/tasks/permissions'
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

const candidatesFor = async (caller: Caller, channel: string, key?: string) => {
  const label = key === undefined || key === '' ? undefined : [key]
  const actor = callerActor(caller)
  const identities = await caller.identities()
  const claimable = ({ message }: ThreadSummaryView) =>
    isTaskRoot(message) && taskPermissions(message, actor, { identities }).claim ? [message] : []
  const direct = await taskQueuePage(
    caller.board,
    {
      channel,
      state: 'ready',
      label,
      limit: CLAIM_ATTEMPTS,
    },
    caller.identity.profile
  )
  const roots = direct.tasks.flatMap(claimable)
  if (roots.length) {
    return { roots, ready: direct.tasks.length, exhausted: direct.next === null }
  }

  let ready = 0
  const { items, next } = await collectPages(
    async (after) => {
      const page = await taskQueuePage(caller.board, {
        channel,
        state: 'ready',
        label,
        limit: CLAIM_PAGE,
        after,
      })
      ready += page.tasks.length
      return { items: page.tasks.flatMap(claimable), cursor: page.next }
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

const firstClaimed = async <Claimed>(claim: (root: TaskRoot) => Promise<Claimed>, candidates: TaskRoot[]): Promise<Claimed | null> => {
  const candidate = candidates.at(0)
  if (!candidate) {
    return null
  }
  try {
    return await claim(candidate)
  } catch (error) {
    const board = asBoardError(error)
    if (!board || !LOST_RACES.has(board.code)) {
      throw error
    }
  }
  return await firstClaimed(claim, candidates.slice(1))
}

export const claimNext = async (caller: Caller, input: { id?: string; channel?: string; label?: string; lease: number }) => {
  const { id, channel, label, lease } = input
  const actor = callerActor(caller)
  const claim = async (root: TaskRoot) => ({ claimed: true as const, claim: await claimTask(actor, root, lease) })
  if (id !== undefined) {
    return await claim(await readTaskRoot(caller, id))
  }
  if (channel === undefined) {
    throw new ToolError('invalid_request', 'Pass a task id or a channel.')
  }
  const candidates = await candidatesFor(caller, caller.channel(channel), label)
  const claimed = await firstClaimed(claim, candidates.roots)
  if (claimed) {
    return claimed
  }
  return { claimed: false as const, task: null, reason: nothingClaimed(candidates), readyLookedAt: candidates.ready }
}
