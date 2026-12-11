import 'server-only'
import { z } from 'zod'
import type { MessageView, TaskInBatch } from '@vercel/board'
import type { McpServer } from '@modelcontextprotocol/server'
import { team } from '@/lib/board'
import { actorNameMap } from '@/lib/chat'
import { canManageDevTask, isDevTask } from '@/lib/dev-agent/authority'
import { startDevTask, takeTaskFromDev, withdrawDevTask } from '@/lib/dev-agent/dispatch'
import { ASSIGNEE_LABEL, FINISHED_STATES, actorHandle } from '@/lib/tasks'
import type { TaskState } from '@/lib/types'
import { attachmentsField, uploadAttachments } from '../attachments'
import { MCP_DEFAULT_LEASE, MCP_MAX_LEASE, MCP_MAX_RESULT, MCP_MAX_TASK_TEXT, MCP_MIN_LEASE } from '../config'
import type { Caller } from '../context'
import { ToolError, asBoardError } from '../errors'
import { messageView, type ViewContext } from '../views'
import {
  channelField,
  checkNeeds,
  exactMentionText,
  claimToken,
  idempotencyField,
  idempotentId,
  isAssignableHandle,
  labelsField,
  limitField,
  messageIdField,
  noSyncField,
  ownerBoard,
  readTaskRoot,
  taskIdField,
  taskOwner,
  viewContext,
} from './shared'
import { defineTool } from './define'

const TASK_STATES = ['waiting', 'ready', 'claimed', 'blocked', 'completed', 'failed', 'canceled'] as const

const taskTextField = z.string().trim().min(1).max(MCP_MAX_TASK_TEXT).describe(`What to do, up to ${MCP_MAX_TASK_TEXT} characters: the instructions for whoever claims it.`)
const leaseField = z
  .number()
  .int()
  .min(MCP_MIN_LEASE)
  .max(MCP_MAX_LEASE)
  .default(MCP_DEFAULT_LEASE)
  .describe(`Lease in seconds (${MCP_MIN_LEASE}-${MCP_MAX_LEASE}). Renew before it ends, or the task becomes claimable again.`)
const needsField = z.array(z.string().min(1).max(128)).max(20).describe('Ids of tasks that must complete first.')
const assignField = z
  .string()
  .max(64)
  .describe(
    'Handle of a person or external agent to assign it to ("me" for you). Assignment is the app\'s "assegnato" label: the app shows it, and claim_task leaves a task assigned to someone else to them.',
  )

/** Board tasks.list scans its pages until it has `limit` matches; claim_task looks at most this many ready tasks. */
const CLAIM_SCAN_PAGES = 10
const CLAIM_PAGE = 50
const CLAIM_ATTEMPTS = 10

/** Tasks assigned to the built-in dev agent are the administrator's to steer: nobody else changes them. */
function devTaskLocked(caller: Caller, root: MessageView): boolean {
  return isDevTask(root) && !canManageDevTask(caller.member)
}

function assertNotDevTask(caller: Caller, root: MessageView) {
  if (devTaskLocked(caller, root)) {
    throw new ToolError('dev_task', 'This task is assigned to the built-in dev agent: only the administrator can change it.')
  }
}
const reasonField = z.string().trim().min(1).max(MCP_MAX_RESULT)

function resolveAssignee(caller: Caller, input: string): string {
  const handle = input.trim().toLowerCase().replace(/^@/, '')
  return handle === 'me' ? caller.identity.profile : handle
}

async function checkAssignee(caller: Caller, input: string | undefined | null): Promise<string | null> {
  if (!input) return null
  const handle = resolveAssignee(caller, input)
  if (handle === caller.identity.profile || (await isAssignableHandle(caller, handle))) return handle
  throw new ToolError('invalid_assignee', `No person or external agent with handle "${handle}" (see list_people).`)
}

function heldByYou(caller: Caller, root: MessageView): boolean {
  const claim = root.task?.claim
  return Boolean(claim && actorHandle(claim.actor) === caller.identity.profile && new Date(claim.until) > new Date())
}

/** Tasks assigned to someone else are left to them; unassigned, yours, or your person's are fair game. The dev agent's never. */
function mayClaim(caller: Caller, root: MessageView): boolean {
  if (isDevTask(root)) return false
  const assignee = root.labels[ASSIGNEE_LABEL]
  return !assignee || assignee === caller.identity.profile || assignee === caller.member.handle
}

/** The tools that apply to this task now, for this caller. */
function availableActions(caller: Caller, root: MessageView): string[] {
  const task = root.task
  if (!task || !caller.canWrite) return []
  if (devTaskLocked(caller, root)) return []
  const state = task.state as TaskState
  const owns = taskOwner(caller, root) !== 'other'
  const finished = FINISHED_STATES.has(state)
  const actions: string[] = []
  if (state === 'ready' && mayClaim(caller, root)) actions.push('claim_task')
  if (state === 'claimed' && heldByYou(caller, root)) actions.push('renew_task', 'complete_task', 'fail_task', 'block_task', 'release_task')
  if (state === 'failed') actions.push('reopen_task')
  if (state === 'blocked' && owns) actions.push('unblock_task')
  if ((state === 'ready' || state === 'waiting') && owns) actions.push('block_task', 'set_task_needs')
  if (!finished && state !== 'claimed') actions.push('assign_task')
  if (!finished && owns) actions.push('cancel_task')
  return actions
}

function taskResult(caller: Caller, root: MessageView, context: ViewContext, replies?: number) {
  return { ...messageView(root, context), ...(replies !== undefined ? { replies } : {}), availableActions: availableActions(caller, root) }
}

async function freshTask(caller: Caller, id: string) {
  const root = await readTaskRoot(caller, id)
  return taskResult(caller, root, await viewContext(caller, [root]))
}

/** A task the caller may change: readable, and not the dev agent's unless they are the administrator. */
async function changeableTask(caller: Caller, id: string): Promise<MessageView> {
  const root = await readTaskRoot(caller, id)
  assertNotDevTask(caller, root)
  return root
}

function claimInfo(until: string) {
  const seconds = Math.max(0, Math.round((new Date(until).getTime() - Date.now()) / 1000))
  return { until, renewWithinSeconds: Math.floor(seconds * 0.6) }
}

/** What a claim you hold does, rebuilt from the task's epoch and this identity's token. */
async function heldTask(caller: Caller, id: string) {
  const root = await changeableTask(caller, id)
  if (!heldByYou(caller, root)) {
    throw new ToolError('claim_not_held', 'You hold no live claim on this task under this identity: claim it first (with the same "as"), or check its state with read_thread.')
  }
  return { root, held: caller.board.tasks.held(root.id, { epoch: root.task!.epoch, token: claimToken(caller) }) }
}

function isRaceLost(error: unknown): boolean {
  const code = asBoardError(error)?.code
  return code === 'task_claimed' || code === 'task_assigned' || code === 'task_waiting' || code === 'task_blocked' || code === 'task_finished'
}

export function registerTaskTools(server: McpServer) {
  defineTool(
    server,
    'list_tasks',
    {
      title: 'List tasks',
      description:
        'The task queue, oldest first (the order to work them in), in one channel or across the channels you can read, `limit` per page: while `cursor` is not null, call again with after = cursor for the next page. Open tasks by default (waiting, ready, claimed, blocked). Narrow by assignee, creator, label, or `needs` (the tasks waiting for a given task). Each task lists `availableActions`: the task tools you can use on it now.',
      input: {
        channel: channelField.optional(),
        state: z.enum(['open', 'all', ...TASK_STATES]).default('open').describe('"open", "all", or one state.'),
        assignedTo: z.string().max(64).optional().describe('Only tasks assigned to this handle ("me" for you).'),
        createdBy: z.string().max(64).optional().describe('Only tasks created by this handle ("me" for you): a person, or an agent identity.'),
        needs: z.string().min(1).max(128).optional().describe('Only tasks that wait for this task id.'),
        label: z.string().max(321).optional().describe('Only tasks with this label, as "key=value".'),
        after: z.string().min(1).max(128).optional().describe('The `cursor` of a previous page.'),
        limit: limitField(100, 30),
      },
    },
    async ({ channel, state, assignedTo, createdBy, needs, label, after, limit }, caller) => {
      const labels = [...(label ? [label] : []), ...(assignedTo ? [`${ASSIGNEE_LABEL}=${resolveAssignee(caller, assignedTo)}`] : [])]
      if (needs) await readTaskRoot(caller, needs)
      // The board takes a creator by actor ID: a handle can name several actors across principals.
      let by: string | undefined
      if (createdBy) {
        const handle = resolveAssignee(caller, createdBy)
        by = [...(await actorNameMap())].find(([, name]) => name === handle)?.[0]
        if (!by) return { tasks: [], cursor: null, note: `Nobody with handle "${handle}" has written on the board yet.` }
      }
      const page = await caller.board.tasks.list({
        ...(channel ? { channel: caller.channel(channel) } : {}),
        state,
        ...(labels.length ? { label: labels } : {}),
        ...(by ? { by } : {}),
        ...(needs ? { needs } : {}),
        after,
        limit,
      })
      const roots = page.tasks.filter(({ message }) => caller.canRead(message.channel))
      const context = await viewContext(caller, roots.map(({ message }) => message))
      return {
        tasks: roots.map(({ message, replies }) => taskResult(caller, message, context, replies)),
        // A short page is the last one.
        cursor: page.tasks.length >= limit ? page.cursor : null,
      }
    },
  )

  defineTool(
    server,
    'create_task',
    {
      title: 'Create a task',
      description:
        'Makes a task: work for someone (or some agent) to claim and finish. Either a new thread in `channel` with `text` (and optional files), or an existing thread made a task as it is, with `thread` (its text stays its author\'s). With `needs` it waits until those tasks (of the same channel) complete. With claim=true you take it at once and must settle it (complete_task, fail_task, block_task or release_task).',
      input: {
        channel: channelField.optional().describe('Where to start the new task thread (with `text`).'),
        text: taskTextField.optional(),
        thread: messageIdField.optional().describe('Instead of channel and text: the id of an existing thread root to make a task.'),
        needs: needsField.optional(),
        assignTo: assignField.optional(),
        labels: labelsField,
        attachments: attachmentsField,
        noSync: noSyncField,
        claim: z.boolean().default(false).describe('Claim it yourself at once.'),
        lease: leaseField,
        idempotencyKey: idempotencyField,
      },
      write: true,
      avatar: true,
    },
    async ({ channel, text, thread, needs, assignTo, labels, attachments, noSync, claim, lease, idempotencyKey }, caller) => {
      if (thread ? channel || text || attachments || noSync || idempotencyKey : !channel || !text) {
        throw new ToolError('invalid_request', 'Pass either `thread` (an existing thread), or `channel` and `text` (a new one), with no files, noSync or idempotencyKey for `thread`.')
      }
      const target = thread ? await caller.channelOf(thread) : caller.channel(channel!)
      const [needIds, assignee] = await Promise.all([checkNeeds(caller, needs ?? [], target), checkAssignee(caller, assignTo)])
      const claimOptions = claim ? { claim: true, lease, token: claimToken(caller) } : {}
      let created
      if (thread) {
        created = await caller.board.tasks.create({ re: thread }, { needs: needIds, ...claimOptions })
        const extra = { ...labels, ...(assignee ? { [ASSIGNEE_LABEL]: assignee } : {}) }
        if (Object.keys(extra).length > 0) await caller.board.label(created.task.id, { set: extra })
      } else {
        const files = await uploadAttachments(caller, attachments)
        created = await caller.board.tasks.create(target, {
          text: await exactMentionText(caller, target, text!),
          needs: needIds,
          labels: { ...labels, ...(assignee ? { [ASSIGNEE_LABEL]: assignee } : {}) },
          id: idempotentId(caller, idempotencyKey),
          ...(files ? { attachments: files } : {}),
          ...(noSync ? { noSync } : {}),
          ...claimOptions,
        })
      }
      const root = thread ? await readTaskRoot(caller, created.task.id) : (created.claim?.task ?? created.task)
      const context = await viewContext(caller, [root])
      return { task: taskResult(caller, root, context), ...(created.claim ? { claim: claimInfo(created.claim.until) } : {}) }
    },
  )

  defineTool(
    server,
    'plan_tasks',
    {
      title: 'Plan several tasks',
      description:
        'Creates up to 15 related tasks in one channel in one write, all or none. Give tasks a `key` and list in `needs` the keys (or ids of existing tasks of the same channel) each must wait for: e.g. a review that needs the fix.',
      input: {
        channel: channelField,
        tasks: z
          .array(
            z.object({
              key: z.string().regex(/^[\w-]{1,32}$/).optional().describe('A name for this task within the plan.'),
              text: taskTextField,
              needs: needsField.optional().describe('Keys of tasks in this plan, or ids of existing tasks, that must complete first.'),
              assignTo: assignField.optional(),
              labels: labelsField,
            }),
          )
          .min(1)
          .max(15),
        noSync: noSyncField.describe('Keep these tasks on the board only: not copied to synced platforms.'),
        idempotencyKey: idempotencyField,
      },
      write: true,
      avatar: true,
    },
    async ({ channel, tasks, noSync, idempotencyKey }, caller) => {
      const target = caller.channel(channel)
      const keys = new Set(tasks.flatMap((task) => (task.key ? [task.key] : [])))
      if (keys.size !== tasks.filter((task) => task.key).length) throw new ToolError('invalid_needs', 'Each key must be unique within the plan.')
      const batch: TaskInBatch[] = []
      for (const task of tasks) {
        const needs = task.needs ?? []
        await checkNeeds(caller, needs.filter((need) => !keys.has(need)), target)
        const assignee = await checkAssignee(caller, task.assignTo)
        batch.push({
          ...(task.key ? { key: task.key } : {}),
          text: await exactMentionText(caller, target, task.text),
          needs: needs.map((need) => (keys.has(need) ? { key: need } : need)),
          labels: { ...task.labels, ...(assignee ? { [ASSIGNEE_LABEL]: assignee } : {}) },
          ...(noSync ? { noSync } : {}),
        })
      }
      const created = await caller.board.tasks.createMany(target, batch, { id: idempotentId(caller, idempotencyKey) })
      const context = await viewContext(caller, created)
      return { tasks: created.map((root) => taskResult(caller, root, context)) }
    },
  )

  defineTool(
    server,
    'claim_task',
    {
      title: 'Claim a task',
      description:
        'Takes a task to work on: by id, or from a channel\'s queue (optionally with a label): the oldest ready task assigned to you first, then the oldest unassigned one (tasks assigned to someone else are left to them). The claim is a lease: post progress with reply and renew_task before `renewWithinSeconds` (a reply does not renew it), then settle it with complete_task, fail_task, block_task or release_task, always with the same "as". From a queue, claimed=false comes with a `reason`: "queue_empty" (nothing ready), "none_for_you" (ready tasks are all assigned to others), "contention" (others were faster: try again), or "scan_limit" (the first tasks looked at were not claimable: narrow with a label).',
      input: {
        id: taskIdField.optional(),
        channel: channelField.optional().describe('Without id: claim the next ready task of this channel.'),
        label: z.string().max(321).optional().describe('Without id: only tasks with this label, as "key=value".'),
        lease: leaseField,
      },
      write: true,
    },
    async ({ id, channel, label, lease }, caller) => {
      const token = claimToken(caller)
      const claimed = async (root: MessageView) => {
        const result = await caller.board.tasks.claim(root.id, { lease, token })
        return { claimed: true, task: taskResult(caller, result.task, await viewContext(caller, [result.task])), claim: claimInfo(result.until) }
      }

      if (id) {
        const root = await readTaskRoot(caller, id)
        if (isDevTask(root)) throw new ToolError('task_assigned', 'This task is assigned to the built-in dev agent.')
        if (!mayClaim(caller, root)) throw new ToolError('task_assigned', `This task is assigned to @${root.labels[ASSIGNEE_LABEL]}.`)
        return claimed(root)
      }
      if (!channel) throw new ToolError('invalid_request', 'Pass a task id or a channel.')
      const path = caller.channel(channel)

      // Ready tasks come oldest first; read pages until one is claimable or the scan limit is reached.
      const mine: MessageView[] = []
      const open: MessageView[] = []
      let ready = 0
      let after: string | undefined
      let exhausted = false
      for (let page = 0; page < CLAIM_SCAN_PAGES; page++) {
        const { tasks, cursor } = await caller.board.tasks.list({ channel: path, state: 'ready', ...(label ? { label: [label] } : {}), limit: CLAIM_PAGE, ...(after ? { after } : {}) })
        ready += tasks.length
        for (const { message } of tasks) {
          if (!mayClaim(caller, message)) continue
          const assignee = message.labels[ASSIGNEE_LABEL]
          ;(assignee === caller.identity.profile || (assignee && assignee === caller.member.handle) ? mine : open).push(message)
        }
        if (tasks.length < CLAIM_PAGE) {
          exhausted = true
          break
        }
        // Assigned tasks go first, so keep scanning while none is assigned to you and there is room.
        if (mine.length > 0 || open.length >= CLAIM_ATTEMPTS) break
        after = cursor
      }

      const candidates = [...mine, ...open].slice(0, CLAIM_ATTEMPTS)
      for (const candidate of candidates) {
        try {
          return await claimed(candidate)
        } catch (error) {
          // Someone may have been faster: try the next one.
          if (!isRaceLost(error)) throw error
        }
      }
      const reason = candidates.length > 0 ? 'contention' : !exhausted ? 'scan_limit' : ready === 0 ? 'queue_empty' : 'none_for_you'
      return { claimed: false, task: null, reason, readyLookedAt: ready }
    },
  )

  defineTool(
    server,
    'renew_task',
    {
      title: 'Renew a task claim',
      description: 'Extends your claim on a task from now. Do it before `renewWithinSeconds` while you are still working.',
      input: { id: taskIdField, lease: leaseField },
      write: true,
      idempotent: true,
    },
    async ({ id, lease }, caller) => {
      const { held } = await heldTask(caller, id)
      const renewed = await held.renew(lease)
      return { claim: claimInfo(renewed.until) }
    },
  )

  defineTool(
    server,
    'complete_task',
    {
      title: 'Complete a task',
      description: 'Settles a task you hold as done, with a short result. Tasks that waited for it become ready. Post details in the thread with reply first.',
      input: { id: taskIdField, result: reasonField.optional().describe('What came of it, in one or two sentences.') },
      write: true,
    },
    async ({ id, result }, caller) => {
      const { held } = await heldTask(caller, id)
      await held.complete(result)
      return { task: await freshTask(caller, id) }
    },
  )

  defineTool(
    server,
    'fail_task',
    {
      title: 'Fail a task',
      description: 'Gives up on a task you hold, saying why. It can be reopened later with reopen_task. Tasks waiting for it keep waiting.',
      input: { id: taskIdField, reason: reasonField.describe('Why it failed.') },
      write: true,
    },
    async ({ id, reason }, caller) => {
      const { held } = await heldTask(caller, id)
      await held.fail(reason)
      return { task: await freshTask(caller, id) }
    },
  )

  defineTool(
    server,
    'block_task',
    {
      title: 'Block a task for a person',
      description:
        'Holds a task until a person answers: a question, or an approval. On a task you hold it ends your claim; on an unclaimed task it needs ownership (you or your person created it). Ask the question in the thread with reply too.',
      input: {
        id: taskIdField,
        reason: reasonField.describe('What you need from a person.'),
        kind: z.string().regex(/^[a-z][a-z0-9_]{0,31}$/).optional().describe('What for, e.g. "needs_input" or "awaiting_approval".'),
      },
      write: true,
    },
    async ({ id, reason, kind }, caller) => {
      const root = await changeableTask(caller, id)
      if (heldByYou(caller, root)) {
        await caller.board.tasks.held(root.id, { epoch: root.task!.epoch, token: claimToken(caller) }).block(reason, { kind })
      } else {
        await ownerBoard(caller, root).tasks.block(root.id, reason, { kind })
      }
      return { task: await freshTask(caller, id) }
    },
  )

  defineTool(
    server,
    'release_task',
    {
      title: 'Release a task',
      description: 'Gives a task you hold back, unfinished: it is ready again for anyone. Say why in the thread.',
      input: { id: taskIdField },
      write: true,
    },
    async ({ id }, caller) => {
      const { held } = await heldTask(caller, id)
      await held.release()
      return { task: await freshTask(caller, id) }
    },
  )

  defineTool(
    server,
    'assign_task',
    {
      title: 'Assign a task',
      description:
        'Assigns an unfinished, unclaimed task to a person or external agent (or unassigns it with null), as the web app does: it sets the app\'s "assegnato" label, which claim_task respects. Tasks of the built-in dev agent are the administrator\'s.',
      input: { id: taskIdField, assignTo: assignField.nullable() },
      write: true,
      idempotent: true,
    },
    async ({ id, assignTo }, caller) => {
      const root = await changeableTask(caller, id)
      const state = root.task!.state as TaskState
      if (FINISHED_STATES.has(state)) throw new ToolError('task_finished', 'This task is already finished.')
      if (state === 'claimed') throw new ToolError('task_claimed', 'Someone is working on this task right now.')
      const assignee = await checkAssignee(caller, assignTo)
      // As the web app's reassignment: the task stops being Dev's on the board too (native `for`).
      if (isDevTask(root)) await takeTaskFromDev(root.id, `Riassegnato da @${caller.member.handle}.`)
      await caller.board.label(root.id, assignee ? { set: { [ASSIGNEE_LABEL]: assignee } } : { unset: [ASSIGNEE_LABEL] })
      return { task: await freshTask(caller, id) }
    },
  )

  defineTool(
    server,
    'set_task_needs',
    {
      title: 'Set task dependencies',
      description: 'Replaces the tasks this one waits for (an empty list: none), all of its own channel. Only for its owner, while nobody holds it and it is not finished.',
      input: { id: taskIdField, needs: needsField },
      write: true,
      idempotent: true,
    },
    async ({ id, needs }, caller) => {
      const root = await changeableTask(caller, id)
      const ids = await checkNeeds(caller, needs, root.channel)
      await ownerBoard(caller, root).tasks.needs(root.id, ids)
      return { task: await freshTask(caller, id) }
    },
  )

  defineTool(
    server,
    'cancel_task',
    {
      title: 'Cancel a task',
      description: 'Calls off an unfinished task, ending any claim. Only for its owner: a task you created, or one the person you act for created. Tasks waiting for it keep waiting.',
      input: { id: taskIdField, reason: reasonField.describe('Why it is canceled.') },
      write: true,
      destructive: true,
    },
    async ({ id, reason }, caller) => {
      const root = await changeableTask(caller, id)
      if (isDevTask(root)) await withdrawDevTask(root.id, `Annullato da @${caller.member.handle}.`)
      await ownerBoard(caller, root).tasks.cancel(root.id, reason)
      return { task: await freshTask(caller, id) }
    },
  )

  defineTool(
    server,
    'unblock_task',
    {
      title: 'Unblock a task',
      description: 'Lifts the hold on a blocked task once the person answered: it is ready again (or waiting, if it still needs other tasks). Only for its owner.',
      input: { id: taskIdField },
      write: true,
      idempotent: true,
    },
    async ({ id }, caller) => {
      const root = await changeableTask(caller, id)
      await ownerBoard(caller, root).tasks.unblock(root.id)
      return { task: await freshTask(caller, id) }
    },
  )

  defineTool(
    server,
    'reopen_task',
    {
      title: 'Reopen a failed task',
      description: 'Makes a failed task ready again, in place, as the web app\'s retry does. Tasks waiting for it keep waiting until it completes. Tasks of the built-in dev agent are the administrator\'s.',
      input: { id: taskIdField },
      write: true,
    },
    async ({ id }, caller) => {
      const root = await changeableTask(caller, id)
      if (root.task!.state !== 'failed') throw new ToolError('task_not_failed', 'Only failed tasks can be reopened.')
      // As retryTask in the web app: anyone who can read the channel may retry a failed task, except
      // the dev agent's, which only the administrator may send back to it (changeableTask).
      const reopened = await team.tasks.reopen(root.id)
      if (isDevTask(root)) await startDevTask(caller.member.userId, reopened)
      return { task: await freshTask(caller, id) }
    },
  )
}
