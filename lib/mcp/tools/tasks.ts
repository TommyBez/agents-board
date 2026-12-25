import 'server-only'
import { z } from 'zod'

import { APP_URL } from '@/lib/app-url'
import { team } from '@/lib/board'
import { boardPrincipal, profileActor } from '@/lib/board/connection'
import { projectPath } from '@/lib/channels/routes'
import { assignTask, cancelTask, reopenTask, setNeeds, unblockTask } from '@/lib/tasks/commands'
import { fieldFilter, PRIORITIES, validProject } from '@/lib/tasks/labels'
import { progressOf, projectsOf } from '@/lib/tasks/overview'
import { taskQueuePage } from '@/lib/tasks/queue'
import { taskSnapshot } from '@/lib/tasks/snapshot'
import { TASK_STATES } from '@/lib/tasks/state'

import { demand } from '../errors'
import { assigneeInput, changeTask, freshTask, readTaskRoot } from '../tasks/access'
import { viewsFor } from '../views'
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
      const views = await viewsFor(caller, compact ? [] : roots.map(({ message }) => message))
      if (compact) {
        const tasks = views.compactTasks(roots)
        return { tasks, pageProgress: progressOf(tasks), cursor: page.next }
      }
      return { tasks: roots.map(({ message, replies }) => views.task(message, replies)), cursor: page.next }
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
      return await changeTask(caller, id, assignTask, assigneeInput(caller, assignTo), expected)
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
    run: async ({ id, needs }, caller) => await changeTask(caller, id, setNeeds, needs),
  }),

  cancel_task: defineTool({
    title: 'Cancel a task',
    description:
      'Calls off an unfinished task, ending any claim. Only for its owner: a task you created, or one the person you act for created. Tasks waiting for it keep waiting.',
    input: { id: taskIdField, reason: reasonField.describe('Why it is canceled.') },
    write: true,
    destructive: true,
    capabilities: ['cancel'],
    run: async ({ id, reason }, caller) => await changeTask(caller, id, cancelTask, reason),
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
        demand((after ?? idempotencyKey) === undefined, 'invalid_request', 'Only use after and idempotencyKey with an answer.')
        return await changeTask(caller, id, unblockTask, { epoch })
      }
      const complete = epoch !== undefined && after !== undefined && idempotencyKey !== undefined
      demand(complete, 'invalid_request', 'An answer requires epoch, after and idempotencyKey.')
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
    run: async ({ id }, caller) => await changeTask(caller, id, reopenTask),
  }),

  list_projects: defineTool({
    title: 'Review projects and next deadlines',
    description:
      'Summaries of readable tasks with a project label. Use reviewIds for blocked or failed work and readyIds for candidates, then read_thread before acting. Canceled tasks do not count toward progress. When partial, counts cover this page only. Continue with after=cursor until null and combine rows by name. Use list_tasks for assignees and details.',
    input: {
      channel: channelField.optional(),
      project: projectField.optional(),
      after: cursorField,
      limit: limitField(100, 100).describe('Tasks per page, grouped by project.'),
    },
    shared: {},
    run: async ({ channel, project, after, limit }, caller) => {
      const page = await taskQueuePage(caller.board, {
        channel: caller.channel(channel),
        state: 'all',
        after,
        limit,
        label: fieldFilter({ project }).label ?? ['project'],
      })
      const live = await caller.access.recheck()
      const tasks = page.tasks.flatMap(({ message }) => {
        const task = message.deleted ? null : taskSnapshot(message)
        return task && live.canRead(task.channel) && validProject(task.project) ? [{ ...task, project: task.project }] : []
      })
      return {
        projects: projectsOf(tasks).map((summary) => ({
          ...summary,
          url: APP_URL + projectPath(summary.name, caller.space?.path),
        })),
        cursor: page.next,
        partial: after !== undefined || page.next !== null,
      }
    },
  }),
}
