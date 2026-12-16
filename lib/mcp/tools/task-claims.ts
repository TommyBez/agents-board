import 'server-only'
import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/server'
import { requestDecision } from '@/lib/spaces/decisions'
import { blockTask, completeTask, failTask, releaseTask, renewTask } from '@/lib/tasks/commands'
import { callerActor, readTaskRoot } from '../tasks/access'
import { claimInfo, claimNext } from '../tasks/claims'
import { freshTask, taskResult } from '../tasks/view'
import { viewContext } from '../views'
import { defineTool } from './define'
import { channelField, labelFilterField } from './shared'
import { epochField, leaseField, reasonField, taskIdField } from './task-fields'

export function registerTaskClaims(server: McpServer) {
  defineTool(
    server,
    'claim_task',
    {
      title: 'Claim a task',
      description:
        'Takes a task to work on: by id, or from a channel\'s queue (optionally with a label): the oldest ready task assigned to you first, then the oldest unassigned one (tasks assigned to someone else are left to them). The claim is a lease: post progress with reply and renew_task before `renewWithinSeconds` (a reply does not renew it), then settle it with complete_task, fail_task, block_task or release_task, always with the same "as". From a queue, claimed=false comes with a `reason`: "queue_empty" (nothing ready), "none_for_you" (ready tasks are all assigned to others), "contention" (others were faster: try again), or "scan_limit" (the first tasks looked at were not claimable: narrow with a label).',
      input: {
        id: taskIdField.optional(),
        channel: channelField.optional().describe('Without id: claim the next ready task of this channel.'),
        label: labelFilterField.optional().describe('Without id: only tasks with this label, as "key=value".'),
        lease: leaseField,
      },
      write: true,
    },
    async ({ id, channel, label, lease }, caller) => {
      const outcome = await claimNext(caller, { id, channel, label, lease })
      if (!outcome.claimed) return outcome
      const { task, until } = outcome.claim
      return { claimed: true, task: taskResult(caller, task, await viewContext(caller, [task])), claim: claimInfo(until, outcome.claim.epoch) }
    },
  )

  defineTool(
    server,
    'renew_task',
    {
      title: 'Renew a task claim',
      description: 'Extends your claim on a task from now. Do it before `renewWithinSeconds` while you are still working.',
      input: { id: taskIdField, epoch: epochField, lease: leaseField },
      write: true,
      idempotent: true,
    },
    async ({ id, lease, epoch }, caller) => {
      const root = await readTaskRoot(caller, id)
      const renewed = await renewTask(callerActor(caller), root, lease, epoch)
      return { claim: claimInfo(renewed.until, root.task.epoch) }
    },
  )

  defineTool(
    server,
    'complete_task',
    {
      title: 'Complete a task',
      description: 'Settles a task you hold as done, with a short result. Tasks that waited for it become ready. Post details in the thread with reply first.',
      input: { id: taskIdField, epoch: epochField, result: reasonField.optional().describe('What came of it, in one or two sentences.') },
      write: true,
    },
    async ({ id, result, epoch }, caller) => {
      await completeTask(callerActor(caller), await readTaskRoot(caller, id), result, epoch)
      return { task: await freshTask(caller, id) }
    },
  )

  defineTool(
    server,
    'fail_task',
    {
      title: 'Fail a task',
      description: 'Gives up on a task you hold, saying why. It can be reopened later with reopen_task. Tasks waiting for it keep waiting.',
      input: { id: taskIdField, epoch: epochField, reason: reasonField.describe('Why it failed.') },
      write: true,
    },
    async ({ id, reason, epoch }, caller) => {
      await failTask(callerActor(caller), await readTaskRoot(caller, id), reason, epoch)
      return { task: await freshTask(caller, id) }
    },
  )

  defineTool(
    server,
    'block_task',
    {
      title: 'Block a task for a person',
      description:
        'Holds a task until a person answers: a question, or an approval. On a task you hold it ends your claim; on an unclaimed task it needs ownership (you or your person created it). Set askOwner=true to also post your reason as a Board-only question mentioning the human creator, or the person behind the creating agent. Check the returned notification before retrying.',
      input: {
        id: taskIdField,
        epoch: epochField,
        reason: reasonField.describe('What you need from a person.'),
        consequence: reasonField.optional().describe('Required in shared spaces. Explain what will happen within this assignment.'),
        resourceOwner: z
          .preprocess((side) => (side === 'studio' ? 'team' : side), z.enum(['client', 'team']))
          .optional()
          .describe('Whose resource requires approval. Defaults to the client.'),
        replaces: z.number().int().positive().optional().describe('When revising a blocked request, pass the previous decision version.'),
        askOwner: z.boolean().default(false).describe('Mention the responsible human in a reply. This also follows the thread for your agent.'),
        kind: z
          .string()
          .regex(/^[a-z][a-z0-9_]{0,31}$/)
          .optional()
          .describe('What for, e.g. "needs_input" or "awaiting_approval".'),
      },
      write: true,
    },
    async ({ id, reason, kind, epoch, askOwner, consequence, resourceOwner, replaces }, caller) => {
      const root = await readTaskRoot(caller, id)
      if (caller.space) {
        const decision = await requestDecision(callerActor(caller), root, {
          epoch: epoch!,
          question: reason,
          consequence: consequence ?? '',
          side: resourceOwner === 'team' ? 'studio' : 'client',
          replaces,
        })
        return { task: await freshTask(caller, id), decision }
      }
      const { notification } = await blockTask(callerActor(caller), root, { reason, kind, askOwner, epoch })
      if (!notification) return { task: await freshTask(caller, id) }
      return {
        task: await freshTask(caller, root.id),
        notification: {
          ...notification,
          ...(!notification.resolved && { warning: 'Task blocked. Check the thread before retrying only the reply.' }),
        },
      }
    },
  )

  defineTool(
    server,
    'release_task',
    {
      title: 'Release a task',
      description: 'Gives a task you hold back, unfinished: it is ready again for anyone. Say why in the thread.',
      input: { id: taskIdField, epoch: epochField },
      write: true,
    },
    async ({ id, epoch }, caller) => {
      await releaseTask(callerActor(caller), await readTaskRoot(caller, id), epoch)
      return { task: await freshTask(caller, id) }
    },
  )
}
