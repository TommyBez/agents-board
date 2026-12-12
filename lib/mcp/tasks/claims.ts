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

export function claimInfo(until: string, epoch: number) {
  const seconds = Math.max(0, Math.round((new Date(until).getTime() - Date.now()) / 1000))
  return { until, epoch, renewWithinSeconds: Math.floor(seconds * 0.6) }
}

async function candidatesFor(caller: Caller, channel: string, label?: string) {
  const actor = callerActor(caller)
  // Ask the native reservation index first. A backlog of unrelated work must
  // never hide a handoff, even when the shared pool needs several pages.
  const direct = await taskQueuePage(caller.board, {
    channel, state: 'ready', label: label ? [label] : undefined, limit: CLAIM_ATTEMPTS,
  }, caller.identity.profile)
  const roots = direct.tasks.filter(({ message }) => mayClaim(actor, message)).map(({ message }) => message)
  if (roots.length) return { roots, ready: direct.tasks.length, exhausted: !direct.next }

  const assigned: MessageView[] = []
  const open: MessageView[] = []
  let ready = 0
  let after: string | undefined
  let exhausted = false
  // Older tasks use labels instead of reservations, including jobs delegated
  // to our person. Guard those before claiming any unreserved task.
  for (let page = 0; page < CLAIM_SCAN_PAGES; page++) {
    const { tasks, cursor } = await caller.board.tasks.list({
      channel, state: 'ready', label: label ? [label] : undefined, limit: CLAIM_PAGE, after,
    })
    ready += tasks.length
    for (const { message } of tasks) {
      if (!mayClaim(actor, message)) continue
      const queue = taskAssignee(message) ? assigned : open
      if (queue.length < CLAIM_ATTEMPTS) queue.push(message)
    }
    if (tasks.length < CLAIM_PAGE || !cursor) {
      exhausted = true
      break
    }
    if (assigned.length >= CLAIM_ATTEMPTS) break
    after = cursor
  }
  return { roots: [...assigned, ...open].slice(0, CLAIM_ATTEMPTS), ready, exhausted }
}

export async function claimNext(caller: Caller, input: { id?: string; channel?: string; label?: string; lease: number }) {
  const { id, channel, label, lease } = input
  const actor = callerActor(caller)
  const claim = async (root: MessageView) => ({ claimed: true as const, claim: await claimTask(actor, root, lease) })
  if (id) return claim(await readTaskRoot(caller, id))
  if (!channel) throw new ToolError('invalid_request', 'Pass a task id or a channel.')
  const { roots, ready, exhausted } = await candidatesFor(caller, caller.channel(channel), label)
  for (const candidate of roots) {
    try {
      return await claim(candidate)
    } catch (error) {
      const board = asBoardError(error)
      if (!board || !LOST_RACES.has(board.code)) throw error
    }
  }
  const reason = roots.length ? 'contention' : !exhausted ? 'scan_limit' : ready === 0 ? 'queue_empty' : 'none_for_you'
  return { claimed: false as const, task: null, reason, readyLookedAt: ready }
}
