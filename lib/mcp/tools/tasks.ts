import 'server-only'
import { z } from 'zod'

import { team } from '@/lib/board'
import { boardPrincipal, profileActor } from '@/lib/board/connection'
import { assignTask, cancelTask, reopenTask, setNeeds, unblockTask } from '@/lib/tasks/commands'
import { fieldFilter, PRIORITIES } from '@/lib/tasks/labels'
import { progressOf } from '@/lib/tasks/overview'
import { taskQueuePage } from '@/lib/tasks/queue'
import { TASK_STATES } from '@/lib/tasks/state'

import type { Caller } from '../context'
import { ToolError } from '../errors'
import { assigneeInput, callerActor, readTaskRoot } from '../tasks/access'
import { compactTask, freshTask, taskResult } from '../tasks/view'
import { compactContext, viewContext } from '../views'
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

const answerReply = (
  caller: Caller,
  { epoch, answer, after, idempotencyKey }: { epoch?: number; answer?: string; after?: string; idempotencyKey?: string }
): { id: string; text: string; after: string } | null => {
  if (answer === undefined) {
    if (after !== undefined || idempotencyKey !== undefined) {
      throw new ToolError('invalid_request', 'Only use after and idempotencyKey with an answer.')
    }
    return null
  }
  if (epoch === undefined || after === undefined || idempotencyKey === undefined) {
    throw new ToolError('invalid_request', 'An answer requires epoch, after and idempotencyKey.')
  }
  return { id: idempotentId(caller, idempotencyKey), text: answer, after }
}

export const taskTools = [
  defineTool(
    'list_tasks',
    {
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
      target: { channel: 'channel' },
      shared: {},
    },
    async ({ channel, state, project, priority, compact, assignedTo, createdBy, needs, label, after, limit }, caller) => {
      const filter = fieldFilter({ project, priority }, label === undefined || label === '' ? [] : [label])
      if (needs !== undefined) {
        await readTaskRoot(caller, needs)
      }
      const creator = assigneeInput(caller, createdBy)
      const by = creator === null ? undefined : profileActor(await boardPrincipal(team), creator)
      const page = await taskQueuePage(
        caller.board,
        {
          ...(channel === undefined ? {} : { channel: caller.channel(channel) }),
          state,
          ...(filter.label ? { label: filter.label } : {}),
          ...(by === undefined ? {} : { by }),
          ...(needs === undefined ? {} : { needs }),
          after,
          limit,
        },
        assigneeInput(caller, assignedTo) ?? undefined
      )
      const live = await caller.access.recheck()
      const roots = page.tasks.filter(({ message }) => live.canRead(message.channel) && filter.matches(message.labels))
      const messages = roots.map(({ message }) => message)
      if (compact) {
        const context = await compactContext(caller, messages)
        const tasks = roots.flatMap((row) => compactTask(caller, row, context) ?? [])
        return { tasks, pageProgress: progressOf(tasks), cursor: page.next }
      }
      const context = await viewContext(caller, messages)
      return {
        tasks: roots.map(({ message, replies }) => taskResult(caller, message, context, replies)),
        cursor: page.next,
      }
    }
  ),

  ...taskCreationTools,
  ...taskClaimTools,

  defineTool(
    'assign_task',
    {
      title: 'Assign a task',
      description:
        'Route unfinished, unclaimed work to a team member or one of their agents who can access this channel, or return it to the pool with null. This reserves the task for that identity and notifies its inbox. Team members reassign any task they read, clients only tasks that they or their agents created. The built-in dev agent takes work only from people in T-Board.',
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
      target: { message: 'id' },
      capabilities: ['assign'],
      shared: {},
    },
    async ({ id, assignTo, expectedAssignee }, caller) => {
      const root = await readTaskRoot(caller, id)
      const expected = expectedAssignee === undefined ? undefined : assigneeInput(caller, expectedAssignee)
      await assignTask(callerActor(caller), root, assigneeInput(caller, assignTo), expected)
      return { task: await freshTask(caller, id) }
    }
  ),

  defineTool(
    'set_task_needs',
    {
      title: 'Set task dependencies',
      description:
        'Replaces the tasks this one waits for (an empty list: none), all of its own channel. Only while nobody holds it and it is not finished. Team members change any task they read, clients only tasks that they or their agents created.',
      input: { id: taskIdField, needs: needsField },
      write: true,
      idempotent: true,
      target: { message: 'id' },
      capabilities: ['needs'],
      shared: {},
    },
    async ({ id, needs }, caller) => {
      await setNeeds(callerActor(caller), await readTaskRoot(caller, id), needs)
      return { task: await freshTask(caller, id) }
    }
  ),

  defineTool(
    'cancel_task',
    {
      title: 'Cancel a task',
      description:
        'Calls off an unfinished task, ending any claim. Only if you, the person you act for or another of their agents created it, or that person manages the space. Tasks waiting for it keep waiting.',
      input: { id: taskIdField, reason: reasonField.describe('Why it is canceled.') },
      write: true,
      destructive: true,
      target: { message: 'id' },
      capabilities: ['cancel'],
      shared: {},
    },
    async ({ id, reason }, caller) => {
      await cancelTask(callerActor(caller), await readTaskRoot(caller, id), reason)
      return { task: await freshTask(caller, id) }
    }
  ),

  defineTool(
    'unblock_task',
    {
      title: 'Unblock a task',
      description:
        'Resumes a task stopped by a question or by an edit of its text, if you or the person you act for created it, or that person manages the space. It never resumes a task waiting for a formal decision. Optionally publish the answer in the thread first with a Board-only answer. For an answer include epoch, after from read_thread.newestReply, and a unique idempotencyKey. Never infer approval from a message or approve on behalf of a person.',
      input: {
        id: taskIdField,
        epoch: epochField,
        answer: reasonField.optional(),
        after: messageIdField.optional(),
        idempotencyKey: idempotencyField,
      },
      write: true,
      idempotent: true,
      target: { message: 'id' },
      capabilities: ['unblock'],
      shared: { input: (input) => input.required({ epoch: true }) },
    },
    async ({ id, epoch, answer, after, idempotencyKey }, caller) => {
      const reply = answerReply(caller, { epoch, answer, after, idempotencyKey })
      const root = await readTaskRoot(caller, id)
      const { outcome, ...result } = await unblockTask(callerActor(caller), root, { epoch, answer: reply ?? undefined })
      if (!reply) {
        return { task: await freshTask(caller, id) }
      }
      return { task: await freshTask(caller, root.id), ...result, outcome }
    }
  ),

  defineTool(
    'reopen_task',
    {
      title: 'Reopen a failed task',
      description:
        "Makes a failed task ready again, in place, as the web app's retry does. Tasks waiting for it keep waiting until it completes. A person retries the tasks of the built-in dev agent in T-Board.",
      input: { id: taskIdField },
      write: true,
      target: { message: 'id' },
      capabilities: ['reopen'],
      shared: {},
    },
    async ({ id }, caller) => {
      const root = await readTaskRoot(caller, id)
      await reopenTask(callerActor(caller), root)
      return { task: await freshTask(caller, id) }
    }
  ),
]
