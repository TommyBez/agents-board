import 'server-only'
import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/server'
import { cancelOwnedTask, reassignTask, retryTaskWork } from '@/lib/tasks/commands'
import { ASSIGNEE_LABEL, canAssign, TASK_STATES } from '@/lib/tasks/policy'
import { ToolError } from '../errors'
import { changeableTask, checkAssignee, checkNeeds, ownerBoard, readTaskRoot, resolveAssignee } from '../tasks/access'
import { freshTask, taskResult } from '../tasks/view'
import { viewContext } from '../views'
import { defineTool } from './define'
import { channelField, limitField } from './shared'
import { registerTaskClaims } from './task-claims'
import { registerTaskCreation } from './task-creation'
import { assignField, needsField, reasonField, taskIdField } from './task-fields'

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
        by = [...(await caller.actorNames())].find(([, name]) => name === handle)?.[0]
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
        cursor: page.tasks.length >= limit ? page.cursor : null,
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
        'Assigns an unfinished, unclaimed task to a person or external agent (or unassigns it with null), as the web app does: it sets the app\'s "assegnato" label, which claim_task respects. Tasks of the built-in dev agent are the administrator\'s.',
      input: { id: taskIdField, assignTo: assignField.nullable() },
      write: true,
      idempotent: true,
    },
    async ({ id, assignTo }, caller) => {
      const root = await changeableTask(caller, id)
      const { state } = root.task
      if (!canAssign(state)) {
        if (state === 'claimed') throw new ToolError('task_claimed', 'Someone is working on this task right now.')
        throw new ToolError('task_finished', 'This task is already finished.')
      }
      const assignee = await checkAssignee(caller, assignTo)
      await reassignTask(caller.board, root, assignee, caller.member.handle)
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
      await cancelOwnedTask(ownerBoard(caller, root), root, reason, caller.member.handle)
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
      if (root.task.state !== 'failed') throw new ToolError('task_not_failed', 'Only failed tasks can be reopened.')
      if (!(await retryTaskWork(root, caller.member))) throw new ToolError('dev_task', 'Dev can only work on tasks created by the administrator.')
      return { task: await freshTask(caller, id) }
    },
  )
}
