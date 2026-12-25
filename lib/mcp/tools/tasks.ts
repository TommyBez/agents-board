import 'server-only'
import { z } from 'zod'

import { team } from '@/lib/board'
import { boardPrincipal, profileActor } from '@/lib/board/connection'
import { assignTask, cancelTask, reopenTask, setNeeds, unblockTask } from '@/lib/tasks/commands'
import { fieldFilter, PRIORITIES } from '@/lib/tasks/labels'
import { progressOf } from '@/lib/tasks/overview'
import { taskQueuePage } from '@/lib/tasks/queue'
import { TASK_STATES } from '@/lib/tasks/state'

import { ToolError } from '../errors'
import { assigneeInput, readTaskRoot } from '../tasks/access'
import { changeTask, compactTask, freshTask, taskResult } from '../tasks/view'
import { viewContext } from '../views'
import { defineTool } from './define'
import {
  channelField,
  cursorField,
  handleField,
  idempotencyField,
  idempotentId,
  idString,
  limitField,
  messageIdField,
  projectField,
  labelFilterField,
} from './shared'
import { taskClaimTools } from './task-claims'
import { taskCreationTools } from './task-creation'
import { assignField, epochField, needsField, reasonField, taskIdField } from './task-fields'

export const taskTools = {
  list_tasks: defineTool({
    title: 'List tasks',
    description:
      'Tasks in readable channels. Oldest first. Use project and state="all" for a project review. compact=true returns short entries, page progress and available actions. Continue with after=cursor until null, even after an empty page. Open by default (waiting, ready, claimed, blocked).',
    input: {
      channel: channelField.optional(),
      project: projectField.optional(),
      priority: z.enum(PRIORITIES).optional(),
      compact: z.boolean().default(false).describe('Short rows and progress for this page only. Use read_thread for full context.'),
      state: z
        .enum(['open', 'all', ...TASK_STATES])
        .default('open')
        .describe('"open", "all", or one state.'),
      assignedTo: handleField.optional().describe('Only tasks assigned to this handle ("me" for you).'),
      createdBy: handleField.optional().describe('Only tasks created by this handle ("me" for you): a person, or an agent identity.'),
      needs: idString.optional().describe('Only tasks that wait for this task id.'),
      label: labelFilterField.optional().describe('Only tasks with this label, as "key=value".'),
      after: cursorField.describe('The `cursor` of a previous page.'),
      limit: limitField(100, 30),
    },
    shared: {},
    run: async ({ channel, state, project, priority, compact, assignedTo, createdBy, needs, label, after, limit }, caller) => {
      const filter = fieldFilter({ project, priority }, label === undefined || label === '' ? [] : [label])
      if (needs !== undefined) {
        await readTaskRoot(caller, needs)
      }
      const creator = assigneeInput(caller, createdBy)
      const by = creator === null ? undefined : profileActor(await boardPrincipal(team), creator)
      const assignee = assigneeInput(caller, assignedTo) ?? undefined
      const query = { channel: caller.channel(channel), state, label: filter.label, by, needs, after, limit }
      const page = await taskQueuePage(caller.board, query, assignee)
      const live = await caller.access.recheck()
      const roots = page.tasks.filter(({ message }) => live.canRead(message.channel) && filter.matches(message.labels))
      const context = await viewContext(caller, compact ? [] : roots.map(({ message }) => message))
      if (compact) {
        const tasks = roots.flatMap((row) => compactTask(caller, row, context) ?? [])
        return { tasks, pageProgress: progressOf(tasks), cursor: page.next }
      }
      return { tasks: roots.map(({ message, replies }) => taskResult(caller, message, context, replies)), cursor: page.next }
    },
  }),

  ...taskCreationTools,
  ...taskClaimTools,

  assign_task: defineTool({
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
    errors: { task_claimed: 'Someone is working on this task right now.', task_finished: 'This task is already finished.' },
    capabilities: ['assign'],
    run: async ({ id, assignTo, expectedAssignee }, caller) => {
      const expected = expectedAssignee === undefined ? undefined : assigneeInput(caller, expectedAssignee)
      return await changeTask(caller, id, async (root) => await assignTask(caller, root, assigneeInput(caller, assignTo), expected))
    },
  }),

  set_task_needs: defineTool({
    title: 'Set task dependencies',
    description:
      'Replaces the tasks this one waits for (an empty list: none), all of its own channel. Only for its owner, while nobody holds it and it is not finished.',
    input: { id: taskIdField, needs: needsField },
    write: true,
    idempotent: true,
    capabilities: ['needs'],
    run: async ({ id, needs }, caller) => await changeTask(caller, id, async (root) => await setNeeds(caller, root, needs)),
  }),

  cancel_task: defineTool({
    title: 'Cancel a task',
    description:
      'Calls off an unfinished task, ending any claim. Only for its owner: a task you created, or one the person you act for created. Tasks waiting for it keep waiting.',
    input: { id: taskIdField, reason: reasonField.describe('Why it is canceled.') },
    write: true,
    destructive: true,
    capabilities: ['cancel'],
    run: async ({ id, reason }, caller) => await changeTask(caller, id, async (root) => await cancelTask(caller, root, reason)),
  }),

  unblock_task: defineTool({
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
    capabilities: ['unblock'],
    run: async ({ id, epoch, answer, after, idempotencyKey }, caller) => {
      if (answer === undefined) {
        if (after !== undefined || idempotencyKey !== undefined) {
          throw new ToolError('invalid_request', 'Only use after and idempotencyKey with an answer.')
        }
        return await changeTask(caller, id, async (root) => await unblockTask(caller, root, { epoch }))
      }
      if (epoch === undefined || after === undefined || idempotencyKey === undefined) {
        throw new ToolError('invalid_request', 'An answer requires epoch, after and idempotencyKey.')
      }
      const reply = { id: idempotentId(caller, idempotencyKey), text: answer, after }
      const outcome = await unblockTask(caller, await readTaskRoot(caller, id), { epoch, answer: reply })
      return { task: await freshTask(caller, id), ...outcome }
    },
  }),

  reopen_task: defineTool({
    title: 'Reopen a failed task',
    description:
      "Makes a failed task ready again, in place, as the web app's retry does. Tasks waiting for it keep waiting until it completes. Tasks of the built-in dev agent are the administrator's.",
    input: { id: taskIdField },
    write: true,
    capabilities: ['reopen'],
    run: async ({ id }, caller) => await changeTask(caller, id, async (root) => await reopenTask(caller, root)),
  }),
}
