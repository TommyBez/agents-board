import 'server-only'
import type { MessageView, TaskInBatch } from '@vercel/board'
import { z } from 'zod'

import { asBoardError, isTasksInChunksError } from '@/lib/board/errors'
import { MAX_TASK_TEXT } from '@/lib/board/limits'
import { assignmentText, MAX_ASSIGNMENT_INPUT } from '@/lib/spaces/expected-result'
import { createPlan, createResumablePlan, createTask, planBatch, promoteThread } from '@/lib/tasks/creation'
import { MAX_ATOMIC_PLAN, MAX_RESUMABLE_PLAN, PLAN_KEY_PATTERN } from '@/lib/tasks/limits'
import { taskSnapshot } from '@/lib/tasks/snapshot'

import { attachmentsField, uploadAttachments } from '../attachments'
import type { Caller } from '../context'
import { notFound, toFailure, ToolError } from '../errors'
import { SAME_KEY_ON_RETRY } from '../instructions'
import { assigneeInput, readTaskRoot } from '../tasks/access'
import { claimInfo } from '../tasks/claims'
import { taskResult } from '../tasks/view'
import { viewContext } from '../views'
import { defineTool } from './define'
import {
  channelField,
  idempotencyField,
  idempotentId,
  messageIdField,
  noSyncField,
  requiredIdempotencyField,
  taskLabelsField,
} from './shared'
import { assignField, leaseField, needsField } from './task-fields'

const taskTextField = z
  .string()
  .trim()
  .min(1)
  .max(MAX_TASK_TEXT)
  .describe(`What to do, up to ${MAX_TASK_TEXT} characters: the instructions for whoever claims it.`)
const recipientField = assignField
  .refine((handle) => handle.trim() !== '', 'Choose a recipient from list_people.')
  .describe('Exact handle of a recipient with acceptsAssignments from list_people.')

const receipts = (created: (MessageView | undefined)[], plan: TaskInBatch[]) =>
  created.map((message, index) => {
    const { key } = plan[index]
    if (!message) {
      return { index, key, id: null }
    }
    const task = taskSnapshot(message)
    return { index, key, id: message.id, state: task?.state, assignee: task?.assignee ?? null }
  })

const writeResumablePlan = async (caller: Caller, channel: string, plan: TaskInBatch[], id: string) => {
  const checkAccess = async () => {
    const access = await caller.live()
    if (!access.canRead(channel)) {
      throw notFound('Channel')
    }
  }
  try {
    const created = await createResumablePlan(caller, channel, plan, id, checkAccess)
    return { complete: true, tasks: receipts(created, plan) }
  } catch (error) {
    if (!isTasksInChunksError(error)) {
      throw error
    }
    if (error.cause instanceof ToolError) {
      throw error.cause
    }
    await checkAccess()
    const cause = asBoardError(error.cause)
    const failure = cause ? toFailure(cause) : { code: 'unconfirmed', message: 'A write could not be confirmed.' }
    return {
      complete: false,
      tasks: receipts(error.created, plan),
      failure,
      retry: !cause || cause.status === 0 || cause.status === 429 || cause.status >= 500 ? 'repeat_same_request' : 'check_failure',
    }
  }
}

export const taskCreationTools = {
  create_task: defineTool({
    title: 'Create a task',
    description:
      "Makes a task: work for someone (or some agent) to claim and finish. Either a new thread in `channel` with `text` (and optional files), or an existing thread made a task as it is, with `thread` (its text stays its author's). With `needs` it waits until those tasks (of the same channel) complete. With claim=true you take it at once and must settle it (complete_task, fail_task, block_task or release_task).",
    input: {
      channel: channelField.optional().describe('Where to start the new task thread (with `text`).'),
      text: taskTextField.optional(),
      expectedResult: taskTextField.optional().describe('Required in shared spaces. Give a specific, verifiable deliverable.'),
      thread: messageIdField.optional().describe('Instead of channel and text: the id of an existing thread root to make a task.'),
      needs: needsField.optional(),
      assignTo: assignField.optional(),
      labels: taskLabelsField,
      attachments: attachmentsField,
      noSync: noSyncField,
      claim: z.boolean().default(false).describe('Claim it yourself at once.'),
      lease: leaseField,
      idempotencyKey: idempotencyField,
    },
    write: true,
    avatar: true,
    message: 'thread',
    createsChannel: true,
    shared: {
      side: 'client',
      description: `Assign one bounded task to a team member or agent with acceptsAssignments. Give a clear objective, constraints and verifiable expectedResult (max ${MAX_ASSIGNMENT_INPUT} characters for text and expectedResult together). ${SAME_KEY_ON_RETRY}`,
      input: (input) =>
        input
          .omit({ thread: true, needs: true, claim: true, lease: true, noSync: true })
          .required({ channel: true, text: true, expectedResult: true })
          .extend({ assignTo: recipientField, idempotencyKey: requiredIdempotencyField }),
    },
    run: async (
      { channel, text, expectedResult, thread, needs, assignTo, labels, attachments, noSync, claim, lease, idempotencyKey },
      caller
    ) => {
      const task = { needs: needs ?? [], assignee: assigneeInput(caller, assignTo), labels, ...(claim && { claim: lease }) }
      const describesNewThread = noSync === true || [channel, text, attachments, idempotencyKey].some((field) => field !== undefined)
      let created
      let root
      let warning: string | undefined
      if (thread !== undefined && !describesNewThread) {
        created = await promoteThread(caller, await caller.rootOf(thread), thread, task)
        root = await readTaskRoot(caller, created.task.id)
        if (!created.labeled) {
          warning =
            'The thread is now a task. Some labels could not be applied. Check the task and assignee before editing. Do not create it again.'
        }
      } else if (thread === undefined && channel !== undefined && text !== undefined) {
        created = await createTask(caller, caller.channel(channel), {
          ...task,
          text: expectedResult === undefined ? text : assignmentText(text, expectedResult),
          id: idempotencyKey === undefined ? undefined : idempotentId(caller, idempotencyKey),
          noSync,
          attachments: async () => await uploadAttachments(caller, attachments),
        })
        root = created.claim?.task ?? created.task
      } else {
        throw new ToolError(
          'invalid_request',
          'Pass either `thread` (an existing thread), or `channel` and `text` (a new one), with no files, noSync or idempotencyKey for `thread`.'
        )
      }
      const context = await viewContext(caller, [root])
      return {
        task: taskResult(caller, root, context),
        ...(warning !== undefined && { warning }),
        ...(created.claim ? { claim: claimInfo(created.claim.until, created.claim.epoch) } : {}),
      }
    },
  }),

  plan_tasks: defineTool({
    title: 'Plan several tasks',
    description: `Plan dependent tasks in one channel. In needs use plan keys or existing same-channel task IDs. Atomic mode creates all or none (up to ${MAX_ATOMIC_PLAN}, fewer with labels or dependencies). Resumable mode writes up to ${MAX_RESUMABLE_PLAN} in batches. Early steps can start immediately. It requires idempotencyKey and returns a compact receipt in input order. If complete is false, null IDs are unconfirmed. Keep the same mode, payload and key when retrying.`,
    input: {
      channel: channelField,
      mode: z.enum(['atomic', 'resumable']).default('atomic'),
      tasks: z
        .array(
          z.object({
            key: z.string().regex(PLAN_KEY_PATTERN).optional().describe('A name for this task within the plan.'),
            text: taskTextField,
            needs: needsField.optional().describe('Keys of tasks in this plan, or ids of existing tasks, that must complete first.'),
            assignTo: assignField.optional(),
            labels: taskLabelsField,
          })
        )
        .min(1)
        .max(MAX_RESUMABLE_PLAN),
      noSync: noSyncField.describe('Keep these tasks on the board only: not copied to synced platforms.'),
      idempotencyKey: idempotencyField,
    },
    write: true,
    avatar: true,
    errors: {
      batch_too_large: 'This atomic plan does not fit. Reduce it or use plan_tasks with mode="resumable" and a stable idempotencyKey.',
    },
    createsChannel: true,
    run: async ({ channel, tasks, mode, noSync, idempotencyKey }, caller) => {
      caller.channel(channel)
      if (mode === 'atomic' && tasks.length > MAX_ATOMIC_PLAN) {
        throw new ToolError('batch_too_large', `Use mode="resumable" and an idempotencyKey for more than ${MAX_ATOMIC_PLAN} tasks.`)
      }
      const id = idempotencyKey === undefined ? undefined : idempotentId(caller, idempotencyKey)
      if (mode === 'resumable' && id === undefined) {
        throw new ToolError('invalid_request', 'A resumable plan needs a stable idempotencyKey.')
      }
      const batch = await planBatch(
        caller,
        channel,
        tasks.map((task) => ({ ...task, needs: task.needs ?? [], assignee: assigneeInput(caller, task.assignTo), noSync }))
      )
      if (mode === 'resumable' && id !== undefined) {
        return await writeResumablePlan(caller, channel, batch, id)
      }
      const { tasks: created } = await createPlan(caller, channel, batch, id)
      const context = await viewContext(caller, created)
      return { complete: true, tasks: created.map((root, index) => ({ ...taskResult(caller, root, context), key: tasks[index].key })) }
    },
  }),
}
