import 'server-only'
import { z } from 'zod'

import { MAX_TASK_TEXT } from '@/lib/board/limits'
import { createPlan, createTask, planBatch, promoteThread } from '@/lib/tasks/creation'
import { expectedLabel, MAX_ASSIGNMENT_INPUT, MAX_EXPECTED_LABEL, taskText } from '@/lib/tasks/expected-result'
import { MAX_ATOMIC_PLAN, MAX_RESUMABLE_PLAN, PLAN_KEY_PATTERN } from '@/lib/tasks/limits'

import { attachmentsField, uploadAttachments } from '../attachments'
import { ToolError } from '../errors'
import { SAME_KEY_ON_RETRY } from '../instructions'
import { assigneeInput, callerActor, readTaskRoot } from '../tasks/access'
import { claimInfo } from '../tasks/claims'
import { writeResumablePlan } from '../tasks/plans'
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
const expectedResultField = taskTextField.optional()
const recipientField = assignField
  .refine((handle) => handle.trim() !== '', 'Choose a recipient from list_people.')
  .describe('Exact handle of a recipient with acceptsAssignments from list_people.')

interface SourceFields {
  channel?: string
  text?: string
  thread?: string
  attachments?: unknown
  noSync?: boolean
  idempotencyKey?: string
}

const taskSource = ({
  channel,
  text,
  thread,
  attachments,
  noSync,
  idempotencyKey,
}: SourceFields): { thread: string } | { channel: string; text: string } => {
  const describesNewThread =
    channel !== undefined || text !== undefined || attachments !== undefined || noSync === true || idempotencyKey !== undefined
  if (thread !== undefined && !describesNewThread) {
    return { thread }
  }
  if (thread === undefined && channel !== undefined && text !== undefined) {
    return { channel, text }
  }
  throw new ToolError(
    'invalid_request',
    'Pass either `thread` (an existing thread), or `channel` and `text` (a new one), with no files, noSync or idempotencyKey for `thread`.'
  )
}

const createTaskTool = defineTool(
  'create_task',
  {
    title: 'Create a task',
    description:
      "Makes a task: work for someone (or some agent) to claim and finish. Either a new thread in `channel` with `text` (and optional files), or an existing thread made a task as it is, with `thread` (its text stays its author's). With `needs` it waits until those tasks (of the same channel) complete. With claim=true you take it at once and must settle it (complete_task, fail_task, block_task, request_decision or release_task).",
    input: {
      channel: channelField.optional().describe('Where to start the new task thread (with `text`).'),
      text: taskTextField.optional(),
      expectedResult: expectedResultField.describe(
        `The specific, verifiable deliverable. Required in shared spaces. Up to ${MAX_EXPECTED_LABEL} characters with \`thread\`, otherwise ${MAX_ASSIGNMENT_INPUT} together with \`text\`.`
      ),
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
    target: { channel: 'channel', message: 'thread', createsChannel: true },
    shared: {
      description: `Assign one bounded task to a team member or agent with acceptsAssignments. Give a clear objective, constraints and verifiable expectedResult (max ${MAX_ASSIGNMENT_INPUT} characters for text and expectedResult together). ${SAME_KEY_ON_RETRY}`,
      input: (input) =>
        input
          .omit({ thread: true, needs: true, claim: true, lease: true, noSync: true })
          .required({ channel: true, text: true, expectedResult: true })
          .extend({ assignTo: recipientField, idempotencyKey: requiredIdempotencyField }),
    },
  },
  async ({ channel, text, expectedResult, thread, needs, assignTo, labels, attachments, noSync, claim, lease, idempotencyKey }, caller) => {
    const source = taskSource({ channel, text, thread, attachments, noSync, idempotencyKey })
    const actor = callerActor(caller)
    const task = { needs: needs ?? [], assignee: assigneeInput(caller, assignTo), labels, ...(claim && { claim: lease }) }
    let created
    let warning: string | undefined
    if ('thread' in source) {
      if (expectedResult !== undefined && expectedResult.length > MAX_EXPECTED_LABEL) {
        throw new ToolError('invalid_request', `With thread, expectedResult can have up to ${MAX_EXPECTED_LABEL} characters.`)
      }
      created = await promoteThread(actor, await caller.rootOf(source.thread), source.thread, {
        ...task,
        labels: { ...labels, ...expectedLabel(expectedResult) },
      })
      if (!created.labeled) {
        warning =
          'The thread is now a task. Some labels could not be applied. Check the task and assignee before editing. Do not create it again.'
      }
    } else {
      created = await createTask(actor, caller.channel(source.channel), {
        ...task,
        text: taskText(source.text, expectedResult),
        id: idempotencyKey === undefined ? undefined : idempotentId(caller, idempotencyKey),
        noSync,
        attachments: async () => await uploadAttachments(caller, attachments),
      })
    }
    const root = 'thread' in source ? await readTaskRoot(caller, created.task.id) : (created.claim?.task ?? created.task)
    const context = await viewContext(caller, [root])
    return {
      task: taskResult(caller, root, context),
      ...(warning !== undefined && { warning }),
      ...(created.claim ? { claim: claimInfo(created.claim.until, created.claim.epoch) } : {}),
    }
  }
)

export const taskCreationTools = [
  createTaskTool,

  defineTool(
    'plan_tasks',
    {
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
              expectedResult: expectedResultField.describe(
                `The specific, verifiable deliverable. Up to ${MAX_ASSIGNMENT_INPUT} characters together with \`text\`.`
              ),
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
      target: { channel: 'channel', createsChannel: true },
    },
    async ({ channel, tasks, mode, noSync, idempotencyKey }, caller) => {
      const target = caller.channel(channel)
      if (mode === 'atomic' && tasks.length > MAX_ATOMIC_PLAN) {
        throw new ToolError('batch_too_large', `Use mode="resumable" and an idempotencyKey for more than ${MAX_ATOMIC_PLAN} tasks.`)
      }
      const id = idempotencyKey === undefined ? undefined : idempotentId(caller, idempotencyKey)
      if (mode === 'resumable' && id === undefined) {
        throw new ToolError('invalid_request', 'A resumable plan needs a stable idempotencyKey.')
      }
      const actor = callerActor(caller)
      const batch = await planBatch(
        actor,
        target,
        tasks.map(({ text, expectedResult, ...task }) => ({
          ...task,
          text: taskText(text, expectedResult),
          needs: task.needs ?? [],
          assignee: assigneeInput(caller, task.assignTo),
          noSync,
        }))
      )
      if (mode === 'resumable' && id !== undefined) {
        return await writeResumablePlan(caller, target, batch, id)
      }
      const { tasks: created } = await createPlan(actor, target, batch, id)
      const context = await viewContext(caller, created)
      return { complete: true, tasks: created.map((root, index) => ({ ...taskResult(caller, root, context), key: tasks[index].key })) }
    }
  ),
]
