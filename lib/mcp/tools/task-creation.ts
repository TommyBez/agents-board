import 'server-only'
import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/server'
import type { TaskInBatch } from '@vercel/board'
import { MAX_TASK_TEXT } from '@/lib/board/limits'
import { assignment, assignmentDirectory } from '@/lib/tasks/assignment'
import { attachmentsField, uploadAttachments } from '../attachments'
import { ToolError } from '../errors'
import { checkAssignee, checkNeeds, readTaskRoot } from '../tasks/access'
import { claimInfo, claimToken } from '../tasks/claims'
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
    async ({ channel, text, thread, needs, assignTo, labels, attachments, noSync, claim, lease, idempotencyKey }, caller) => {
      if (thread ? channel || text || attachments || noSync || idempotencyKey : !channel || !text) {
        throw new ToolError(
          'invalid_request',
          'Pass either `thread` (an existing thread), or `channel` and `text` (a new one), with no files, noSync or idempotencyKey for `thread`.',
        )
      }
      const original = thread ? await caller.rootOf(thread) : undefined
      if (original && (original.id !== thread || original.deleted))
        throw new ToolError('invalid_request', 'Use the ID of an existing thread root.')
      const target = original?.channel ?? caller.channel(channel!)
      const [needIds, assignee] = await Promise.all([checkNeeds(caller, needs ?? [], target), checkAssignee(caller, assignTo, target)])
      if (claim && assignee && assignee !== caller.identity.profile) {
        throw new ToolError('task_assigned', 'You cannot claim work assigned to someone else.')
      }
      const claimOptions = claim ? { claim: true, lease, token: claimToken(caller) } : {}
      const routing = await assignment(caller.board, assignee, labels)
      let created
      let warning: string | undefined
      if (thread) {
        created = await caller.board.tasks.create({ re: thread }, { needs: needIds, for: routing.for, ...claimOptions })
        if (routing.labels && Object.keys(routing.labels).length) {
          const expected = Object.fromEntries(Object.keys(routing.labels).map((key) => [key, original?.labels[key] ?? null]))
          try {
            await caller.board.label(created.task.id, { set: routing.labels, if: expected })
          } catch {
            warning =
              'The thread is now a task. Some labels could not be applied. Check the task and assignee before editing. Do not create it again.'
          }
        }
      } else {
        const files = await uploadAttachments(caller, attachments)
        created = await caller.board.tasks.create(target, {
          text: await caller.writeText(target, text!),
          needs: needIds,
          ...routing,
          id: idempotentId(caller, idempotencyKey),
          ...(files ? { attachments: files } : {}),
          ...(noSync ? { noSync } : {}),
          ...claimOptions,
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
        'Plan dependent tasks in one channel. In needs use plan keys or existing same-channel task IDs. Atomic mode creates all or none (up to 15, fewer with labels or dependencies). Resumable mode writes up to 100 in batches. Early steps can start immediately. It requires idempotencyKey and returns a compact receipt in input order. If complete is false, null IDs are unconfirmed. Keep the same mode, payload and key when retrying.',
      input: {
        channel: channelField,
        mode: z.enum(['atomic', 'resumable']).default('atomic'),
        tasks: z
          .array(
            z.object({
              key: z
                .string()
                .regex(/^[\w-]{1,32}$/)
                .optional()
                .describe('A name for this task within the plan.'),
              text: taskTextField,
              needs: needsField.optional().describe('Keys of tasks in this plan, or ids of existing tasks, that must complete first.'),
              assignTo: assignField.optional(),
              labels: taskLabelsField,
            }),
          )
          .min(1)
          .max(100),
        noSync: noSyncField.describe('Keep these tasks on the board only: not copied to synced platforms.'),
        idempotencyKey: idempotencyField,
      },
      write: true,
      avatar: true,
    },
    async ({ channel, tasks, mode, noSync, idempotencyKey }, caller) => {
      const target = caller.channel(channel)
      if (mode === 'atomic' && tasks.length > 15)
        throw new ToolError('batch_too_large', 'Use mode="resumable" and an idempotencyKey for more than 15 tasks.')
      const id = idempotentId(caller, idempotencyKey)
      if (mode === 'resumable' && !id) throw new ToolError('invalid_request', 'A resumable plan needs a stable idempotencyKey.')
      const keys = new Set(tasks.flatMap((task) => (task.key ? [task.key] : [])))
      if (keys.size !== tasks.filter((task) => task.key).length)
        throw new ToolError('invalid_needs', 'Each key must be unique within the plan.')
      const directory = await assignmentDirectory(target, { ...caller.member, isAdmin: false })
      if (!directory) throw new ToolError('not_found', 'Channel unavailable.')
      await checkNeeds(
        caller,
        tasks.flatMap((step) => step.needs ?? []).filter((need) => !keys.has(need)),
        target,
      )
      const batch: TaskInBatch[] = []
      for (const task of tasks) {
        const needs = [...new Set(task.needs)]
        const assignee = await checkAssignee(caller, task.assignTo, target, directory)
        batch.push({
          ...(task.key ? { key: task.key } : {}),
          text: await caller.writeText(target, task.text),
          needs: needs.map((need) => (keys.has(need) ? { key: need } : need)),
          ...(await assignment(caller.board, assignee, task.labels)),
          ...(noSync ? { noSync } : {}),
        })
      }
      if (mode === 'resumable' && id) return writeResumablePlan(caller, target, batch, id)
      const created = await caller.board.tasks.createMany(target, batch, { id })
      const context = await viewContext(caller, created)
      return { complete: true, tasks: created.map((root, index) => ({ ...taskResult(caller, root, context), key: tasks[index].key })) }
    },
  )
}
