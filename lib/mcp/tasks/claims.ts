import 'server-only'
import { createHmac } from 'node:crypto'
import type { MessageView } from '@vercel/board'
import { actorHandle } from '@/lib/board/actors'
import { asBoardError } from '@/lib/board/errors'
import { taskQueuePage } from '@/lib/tasks/queue'
import { isDevTask, taskAssignee, type TaskRoot } from '@/lib/tasks/policy'
import type { Caller } from '../context'
import { ToolError } from '../errors'
import { changeableTask, readTaskRoot } from './access'

const CLAIM_SCAN_PAGES = 10
const CLAIM_PAGE = 50
const CLAIM_ATTEMPTS = 10
const LOST_RACES = new Set(['task_claimed', 'task_assigned', 'task_waiting', 'task_blocked', 'task_finished'])

// The MCP server is stateless. The profile's proof stays on the server, and Board fences it by epoch.
export function claimToken(caller: Caller): string {
  const secret = process.env.BETTER_AUTH_SECRET
  if (!secret) throw new Error('BETTER_AUTH_SECRET is not set')
  return createHmac('sha256', secret).update(`bacheca-mcp-claim\n${caller.identity.profile}`).digest('base64url')
}

export function claimInfo(until: string, epoch: number) {
  const seconds = Math.max(0, Math.round((new Date(until).getTime() - Date.now()) / 1000))
  return { until, epoch, renewWithinSeconds: Math.floor(seconds * 0.6) }
}

export function heldByYou(caller: Caller, root: TaskRoot): boolean {
  const { claim } = root.task
  return Boolean(claim && actorHandle(claim.actor) === caller.identity.profile && Date.parse(claim.until) > Date.now())
}

export function heldClaim(caller: Caller, root: TaskRoot) {
  return caller.board.tasks.held(root.id, { epoch: root.task.epoch, token: claimToken(caller) })
}

export function checkClaimEpoch(root: TaskRoot, epoch?: number) {
  if (epoch !== undefined && root.task.epoch !== epoch) throw new ToolError('claim_lost', 'This lease is over. Read the thread before doing anything with a newer claim.')
}

export async function heldTask(caller: Caller, id: string, epoch?: number) {
  const root = await changeableTask(caller, id)
  checkClaimEpoch(root, epoch)
  if (!heldByYou(caller, root)) {
    throw new ToolError('claim_not_held', 'You hold no live claim on this task under this identity: claim it first (with the same "as"), or check its state with read_thread.')
  }
  return { root, held: heldClaim(caller, root) }
}

export function mayClaim(caller: Caller, root: MessageView): boolean {
  if (isDevTask(root)) return false
  const assignee = taskAssignee(root)
  return !assignee || assignee === caller.identity.profile || (!root.task?.for && assignee === caller.member.handle)
}

async function candidatesFor(caller: Caller, channel: string, label?: string) {
  // Ask the native reservation index first. A backlog of unrelated work must
  // never hide a handoff, even when the shared pool needs several pages.
  const direct = await taskQueuePage(caller.board, {
    channel, state: 'ready', label: label ? [label] : undefined, limit: CLAIM_ATTEMPTS,
  }, caller.identity.profile)
  const ids = direct.tasks.filter(({ message }) => mayClaim(caller, message)).map(({ message }) => message.id)
  if (ids.length) return { ids, ready: direct.tasks.length, exhausted: !direct.next }

  const assigned: string[] = []
  const open: string[] = []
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
      if (!mayClaim(caller, message)) continue
      const queue = taskAssignee(message) ? assigned : open
      if (queue.length < CLAIM_ATTEMPTS) queue.push(message.id)
    }
    if (tasks.length < CLAIM_PAGE || !cursor) {
      exhausted = true
      break
    }
    if (assigned.length >= CLAIM_ATTEMPTS) break
    after = cursor
  }
  return { ids: [...assigned, ...open].slice(0, CLAIM_ATTEMPTS), ready, exhausted }
}

export async function claimTask(caller: Caller, input: { id?: string; channel?: string; label?: string; lease: number }) {
  const { id, channel, label, lease } = input
  const token = claimToken(caller)
  const claim = async (target: string) => ({ claimed: true as const, claim: await caller.board.tasks.claim(target, { lease, token }) })
  if (id) {
    const root = await readTaskRoot(caller, id)
    if (isDevTask(root)) throw new ToolError('task_assigned', 'This task is assigned to the built-in dev agent.')
    if (!mayClaim(caller, root)) throw new ToolError('task_assigned', `This task is assigned to @${taskAssignee(root)}.`)
    return claim(root.id)
  }
  if (!channel) throw new ToolError('invalid_request', 'Pass a task id or a channel.')
  const { ids, ready, exhausted } = await candidatesFor(caller, caller.channel(channel), label)
  for (const candidate of ids) {
    try {
      return await claim(candidate)
    } catch (error) {
      const board = asBoardError(error)
      if (!board || !LOST_RACES.has(board.code)) throw error
    }
  }
  const reason = ids.length ? 'contention' : !exhausted ? 'scan_limit' : ready === 0 ? 'queue_empty' : 'none_for_you'
  return { claimed: false as const, task: null, reason, readyLookedAt: ready }
}
