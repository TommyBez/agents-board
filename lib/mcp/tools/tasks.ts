import 'server-only'
import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/server'
import { cancelOwnedTask, reassignTask, retryTaskWork } from '@/lib/tasks/commands'
import { CHANNEL_PATTERN } from '@/lib/channels/policy'
import { channelAccess } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import { PRIORITIES, taskFields } from '@/lib/tasks/fields'
import { replyAndUnblock } from '@/lib/tasks/decisions'
import { progressOf } from '@/lib/tasks/overview'
import { taskQueuePage } from '@/lib/tasks/queue'
import { canAssign, TASK_STATES, taskAssignee } from '@/lib/tasks/policy'
import { ToolError } from '../errors'
import { changeableTask, checkAssignee, checkNeeds, ownerBoard, readTaskRoot, resolveAssignee } from '../tasks/access'
import { compactTask, freshTask, taskResult } from '../tasks/view'
import { viewContext } from '../views'
import { defineTool } from './define'
import { channelField, cursorField, idempotencyField, idempotentId, limitField, messageIdField, projectField } from './shared'
import { registerTaskClaims } from './task-claims'
import { registerTaskCreation } from './task-creation'
import { assignField, epochField, needsField, reasonField, taskIdField } from './task-fields'

export function registerTaskTools(server: McpServer) {
  defineTool(
    server,
    'list_tasks',
    {
      title: 'List tasks',
      description:
        'Tasks in readable channels. Oldest first, with native reservations before legacy assignments when filtering by assignee. Use project and state="all" for a project review. compact=true returns short entries, page progress and available actions. Continue with after=cursor until null, even after an empty page. Open by default (waiting, ready, claimed, blocked).',
      input: {
        channel: channelField.optional(),
        project: projectField.optional(),
        priority: z.enum(PRIORITIES).optional(),
        compact: z.boolean().default(false).describe('Short rows and progress for this page only. Use read_thread for full context.'),
        state: z
          .enum(['open', 'all', ...TASK_STATES])
          .default('open')
          .describe('"open", "all", or one state.'),
        assignedTo: z.string().max(64).optional().describe('Only tasks assigned to this handle ("me" for you).'),
        createdBy: z
          .string()
          .max(64)
          .optional()
          .describe('Only tasks created by this handle ("me" for you): a person, or an agent identity.'),
        needs: z.string().min(1).max(128).optional().describe('Only tasks that wait for this task id.'),
        label: z.string().max(321).optional().describe('Only tasks with this label, as "key=value".'),
        after: cursorField.describe('The `cursor` of a previous page.'),
        limit: limitField(100, 30),
      },
    },
    async ({ channel, state, project, priority, compact, assignedTo, createdBy, needs, label, after, limit }, caller) => {
      const labels = label ? [label] : []
      if (project) labels.push(`project=${project}`)
      if (priority && priority !== 'normal') labels.push(`priority=${priority}`)
      if (needs) await readTaskRoot(caller, needs)
      // The board takes a creator by actor ID: a handle can name several actors across principals.
      let by: string | undefined
      if (createdBy) {
        const handle = resolveAssignee(caller, createdBy)
        by = [...(await caller.actorNames())].find(([, name]) => name === handle)?.[0]
        if (!by) return { tasks: [], cursor: null, note: `Nobody with handle "${handle}" has written on the board yet.` }
      }
      const page = await taskQueuePage(
        caller.board,
        {
          ...(channel ? { channel: caller.channel(channel) } : {}),
          state,
          ...(labels.length ? { label: labels } : {}),
          ...(by ? { by } : {}),
          ...(needs ? { needs } : {}),
          after,
          limit,
        },
        assignedTo ? resolveAssignee(caller, assignedTo) : undefined,
      )
      const access = await channelAccess(pool, caller.member.userId)
      const roots = page.tasks.filter(
        ({ message }) =>
          CHANNEL_PATTERN.test(message.channel) &&
          caller.canRead(message.channel) &&
          access.canRead(message.channel) &&
          (!priority || taskFields(message.labels).priority === priority),
      )
      if (compact) {
        const names = await caller.actorNames()
        const tasks = roots.flatMap((row) => compactTask(caller, row, names) ?? [])
        return { tasks, pageProgress: progressOf(tasks), cursor: page.next }
      }
      const context = await viewContext(
        caller,
        roots.map(({ message }) => message),
      )
      return {
        tasks: roots.map(({ message, replies }) => taskResult(caller, message, context, replies)),
        cursor: page.next,
      }
    },
  )

  registerTaskCreation(server)
  registerTaskClaims(server)

  defineTool(
    server,
    'assign_task',
    {
      title: 'Assign a task',
      description:
        'Route unfinished, unclaimed work to a person or external agent who can access this channel, or return it to the pool with null. On shared boards this reserves the task for that identity and notifies its inbox. Built-in Dev is administrator-only.',
      input: {
        id: taskIdField,
        assignTo: assignField.nullable(),
        expectedAssignee: assignField
          .nullable()
          .optional()
          .describe('Refuse if the assignee has changed since your last read. Use null to expect unassigned.'),
      },
      write: true,
      idempotent: true,
    },
    async ({ id, assignTo, expectedAssignee }, caller) => {
      const root = await changeableTask(caller, id)
      const { state } = root.task
      if (!canAssign(state)) {
        if (state === 'claimed') throw new ToolError('task_claimed', 'Someone is working on this task right now.')
        throw new ToolError('task_finished', 'This task is already finished.')
      }
      if (
        expectedAssignee !== undefined &&
        taskAssignee(root) !== (expectedAssignee === null ? null : resolveAssignee(caller, expectedAssignee))
      ) {
        throw new ToolError('assignee_changed', 'This task has a different assignee. Read it again before reassigning.')
      }
      const assignee = await checkAssignee(caller, assignTo, root.channel)
      const { mirrored } = await reassignTask(caller.board, root, assignee, caller.member.handle)
      return {
        task: await freshTask(caller, id),
        ...(!mirrored && {
          warning: 'Reservation saved. The legacy label could not be updated. Check task.assignee before any further changes.',
        }),
      }
    },
  )

  defineTool(
    server,
    'set_task_needs',
    {
      title: 'Set task dependencies',
      description:
        'Replaces the tasks this one waits for (an empty list: none), all of its own channel. Only for its owner, while nobody holds it and it is not finished.',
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
      description:
        'Calls off an unfinished task, ending any claim. Only for its owner: a task you created, or one the person you act for created. Tasks waiting for it keep waiting.',
      input: { id: taskIdField, reason: reasonField.describe('Why it is canceled.') },
      write: true,
      destructive: true,
    },
    async ({ id, reason }, caller) => {
      const root = await changeableTask(caller, id)
      await cancelOwnedTask(ownerBoard(caller, root), root, reason, caller.member.handle)
      return { task: await freshTask(caller, id) }
    },
  )

  defineTool(
    server,
    'unblock_task',
    {
      title: 'Unblock a task',
      description:
        'Owner only. Resume a blocked task once the decision is authorized. Optionally publish the decision in the thread first with a Board-only answer. For an answer include epoch, after from read_thread.newestReply, and a unique idempotencyKey. Never infer approval from a message or approve on behalf of a person.',
      input: {
        id: taskIdField,
        epoch: epochField,
        answer: reasonField.optional(),
        after: messageIdField.optional(),
        idempotencyKey: idempotencyField,
      },
      write: true,
      idempotent: true,
    },
    async ({ id, epoch, answer, after, idempotencyKey }, caller) => {
      const root = await changeableTask(caller, id)
      const owner = ownerBoard(caller, root)
      if (epoch !== undefined && root.task.epoch !== epoch)
        throw new ToolError('task_changed', 'Task changed. Read the thread again before answering.')
      if (answer !== undefined) {
        if (epoch === undefined || !after || !idempotencyKey)
          throw new ToolError('invalid_request', 'An answer requires epoch, after and idempotencyKey.')
        if (root.task.state !== 'blocked') throw new ToolError('task_changed', 'The task is no longer blocked. Check the existing replies.')
        const result = await replyAndUnblock(caller.board, owner, root, {
          text: await caller.writeText(root.channel, answer),
          id: idempotentId(caller, idempotencyKey)!,
          after,
        })
        return { task: await freshTask(caller, root.id), ...result }
      }
      if (after || idempotencyKey) throw new ToolError('invalid_request', 'Only use after and idempotencyKey with an answer.')
      await owner.tasks.unblock(root.id)
      return { task: await freshTask(caller, id) }
    },
  )

  defineTool(
    server,
    'reopen_task',
    {
      title: 'Reopen a failed task',
      description:
        "Makes a failed task ready again, in place, as the web app's retry does. Tasks waiting for it keep waiting until it completes. Tasks of the built-in dev agent are the administrator's.",
      input: { id: taskIdField },
      write: true,
    },
    async ({ id }, caller) => {
      const root = await changeableTask(caller, id)
      if (root.task.state !== 'failed') throw new ToolError('task_not_failed', 'Only failed tasks can be reopened.')
      if (!(await retryTaskWork(root, caller.member)))
        throw new ToolError('dev_task', 'Dev can only work on tasks created by the administrator.')
      return { task: await freshTask(caller, id) }
    },
  )
}
