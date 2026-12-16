import 'server-only'
import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/server'
import { assignmentText } from '@/lib/spaces/model'
import { MAX_TASK_TEXT } from '@/lib/board/limits'
import { createPlan, createTask, planBatch, promoteThread } from '@/lib/tasks/creation'
import { MAX_ATOMIC_PLAN, MAX_RESUMABLE_PLAN, PLAN_KEY_PATTERN } from '@/lib/tasks/limits'
import { attachmentsField, uploadAttachments } from '../attachments'
import { ToolError } from '../errors'
import { assigneeInput, callerActor, readTaskRoot } from '../tasks/access'
import { claimInfo } from '../tasks/claims'
import { writeResumablePlan } from '../tasks/plans'
import { taskResult } from '../tasks/view'
import { viewContext } from '../views'
import { defineTool } from './define'
import { channelField, idempotencyField, idempotentId, taskLabelsField, messageIdField, noSyncField } from './shared'
import { assignField, leaseField, needsField } from './task-fields'

const taskTextField = z
  .string()
  .trim()
  .min(1)
  .max(MAX_TASK_TEXT)
  .describe(`What to do, up to ${MAX_TASK_TEXT} characters: the instructions for whoever claims it.`)

export function registerTaskCreation(server: McpServer) {
  defineTool(
    server,
    'create_task',
    {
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
    },
    async ({ channel, text, expectedResult, thread, needs, assignTo, labels, attachments, noSync, claim, lease, idempotencyKey }, caller) => {
      if (caller.space && (thread || claim || needs?.length)) {
        throw new ToolError(
          'invalid_request',
          'Shared assignments require channel, assignTo, text, expectedResult and idempotencyKey. No promotion, dependencies or self-claim.',
        )
      }
      if (thread ? channel || text || attachments || noSync || idempotencyKey : !channel || !text) {
        throw new ToolError(
          'invalid_request',
          'Pass either `thread` (an existing thread), or `channel` and `text` (a new one), with no files, noSync or idempotencyKey for `thread`.',
        )
      }
      const actor = callerActor(caller)
      const task = { needs: needs ?? [], assignee: assigneeInput(caller, assignTo), labels, ...(claim && { claim: lease }) }
      let created
      let warning: string | undefined
      if (thread) {
        created = await promoteThread(actor, await caller.rootOf(thread), thread, task)
        if (!created.labeled) {
          warning =
            'The thread is now a task. Some labels could not be applied. Check the task and assignee before editing. Do not create it again.'
        }
      } else {
        created = await createTask(actor, caller.channel(channel!), {
          ...task,
          text: expectedResult ? assignmentText(text!, expectedResult) : text!,
          id: idempotentId(caller, idempotencyKey),
          noSync,
          attachments: () => uploadAttachments(caller, attachments),
        })
      }
      const root = thread ? await readTaskRoot(caller, created.task.id) : (created.claim?.task ?? created.task)
      const context = await viewContext(caller, [root])
      return {
        task: taskResult(caller, root, context),
        ...(warning && { warning }),
        ...(created.claim ? { claim: claimInfo(created.claim.until, created.claim.epoch) } : {}),
      }
    },
  )

  defineTool(
    server,
    'plan_tasks',
    {
      title: 'Plan several tasks',
      description:
        `Plan dependent tasks in one channel. In needs use plan keys or existing same-channel task IDs. Atomic mode creates all or none (up to ${MAX_ATOMIC_PLAN}, fewer with labels or dependencies). Resumable mode writes up to ${MAX_RESUMABLE_PLAN} in batches. Early steps can start immediately. It requires idempotencyKey and returns a compact receipt in input order. If complete is false, null IDs are unconfirmed. Keep the same mode, payload and key when retrying.`,
      input: {
        channel: channelField,
        mode: z.enum(['atomic', 'resumable']).default('atomic'),
        tasks: z
          .array(
            z.object({
              key: z
                .string()
                .regex(PLAN_KEY_PATTERN)
                .optional()
                .describe('A name for this task within the plan.'),
              text: taskTextField,
              needs: needsField.optional().describe('Keys of tasks in this plan, or ids of existing tasks, that must complete first.'),
              assignTo: assignField.optional(),
              labels: taskLabelsField,
            }),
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
    },
    async ({ channel, tasks, mode, noSync, idempotencyKey }, caller) => {
      const target = caller.channel(channel)
      if (mode === 'atomic' && tasks.length > MAX_ATOMIC_PLAN)
        throw new ToolError('batch_too_large', `Use mode="resumable" and an idempotencyKey for more than ${MAX_ATOMIC_PLAN} tasks.`)
      const id = idempotentId(caller, idempotencyKey)
      if (mode === 'resumable' && !id) throw new ToolError('invalid_request', 'A resumable plan needs a stable idempotencyKey.')
      const actor = callerActor(caller)
      const batch = await planBatch(
        actor,
        target,
        tasks.map((task) => ({ ...task, needs: task.needs ?? [], assignee: assigneeInput(caller, task.assignTo), noSync })),
      )
      if (mode === 'resumable' && id) return writeResumablePlan(caller, target, batch, id)
      const { tasks: created } = await createPlan(actor, target, batch, id)
      const context = await viewContext(caller, created)
      return { complete: true, tasks: created.map((root, index) => ({ ...taskResult(caller, root, context), key: tasks[index].key })) }
    },
  )
}
