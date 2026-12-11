import 'server-only'
import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/server'
import type { TaskInBatch } from '@vercel/board'
import { MAX_TASK_TEXT } from '@/lib/board/limits'
import { ASSIGNEE_LABEL } from '@/lib/tasks/policy'
import { attachmentsField, uploadAttachments } from '../attachments'
import { ToolError } from '../errors'
import { checkAssignee, checkNeeds, readTaskRoot } from '../tasks/access'
import { claimInfo, claimToken } from '../tasks/claims'
import { taskResult } from '../tasks/view'
import { viewContext } from '../views'
import { defineTool } from './define'
import { channelField, idempotencyField, idempotentId, labelsField, messageIdField, noSyncField } from './shared'
import { assignField, leaseField, needsField } from './task-fields'

const taskTextField = z.string().trim().min(1).max(MAX_TASK_TEXT).describe(`What to do, up to ${MAX_TASK_TEXT} characters: the instructions for whoever claims it.`)

export function registerTaskCreation(server: McpServer) {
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
      const target = thread ? (await caller.rootOf(thread)).channel : caller.channel(channel!)
      const [needIds, assignee] = await Promise.all([checkNeeds(caller, needs ?? [], target), checkAssignee(caller, assignTo)])
      const claimOptions = claim ? { claim: true, lease, token: claimToken(caller) } : {}
      const taskLabels = { ...labels, ...(assignee ? { [ASSIGNEE_LABEL]: assignee } : {}) }
      let created
      if (thread) {
        created = await caller.board.tasks.create({ re: thread }, { needs: needIds, ...claimOptions })
        if (Object.keys(taskLabels).length) await caller.board.label(created.task.id, { set: taskLabels })
      } else {
        const files = await uploadAttachments(caller, attachments)
        created = await caller.board.tasks.create(target, {
          text: await caller.writeText(target, text!),
          needs: needIds,
          labels: taskLabels,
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
          text: await caller.writeText(target, task.text),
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
}
