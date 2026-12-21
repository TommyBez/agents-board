import 'server-only'
import { z } from 'zod'

import { requestDecision } from '@/lib/spaces/decisions'
import { MAX_DECISION_TEXT } from '@/lib/spaces/limits'
import { blockTask, completeTask, failTask, releaseTask, renewTask } from '@/lib/tasks/commands'

import { callerActor, callerInSpace, readTaskRoot } from '../tasks/access'
import { claimInfo, claimNext } from '../tasks/claims'
import { decisionView } from '../tasks/decision'
import { freshTask, taskResult } from '../tasks/view'
import { viewContext } from '../views'
import { defineTool } from './define'
import { channelField, labelFilterField } from './shared'
import { epochField, leaseField, reasonField, taskIdField } from './task-fields'

export const taskClaimTools = [
  defineTool(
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
      target: { channel: 'channel', message: 'id' },
      capabilities: ['claim'],
      shared: {
        description:
          'Take an assignment addressed to you by id or take the next one in this channel. Keep the claim epoch and renew before expiry. Read the current thread before working.',
      },
    },
    async ({ id, channel, label, lease }, caller) => {
      const outcome = await claimNext(caller, { id, channel, label, lease })
      if (!outcome.claimed) {
        return outcome
      }
      const { task, until } = outcome.claim
      return {
        claimed: true,
        task: taskResult(caller, task, await viewContext(caller, [task])),
        claim: claimInfo(until, outcome.claim.epoch),
      }
    }
  ),

  defineTool(
    'renew_task',
    {
      title: 'Renew a task claim',
      description: 'Extends your claim on a task from now. Do it before `renewWithinSeconds` while you are still working.',
      input: { id: taskIdField, epoch: epochField, lease: leaseField },
      write: true,
      idempotent: true,
      target: { message: 'id' },
      capabilities: ['held'],
      shared: { input: (input) => input.required({ epoch: true }) },
    },
    async ({ id, lease, epoch }, caller) => {
      const root = await readTaskRoot(caller, id)
      const renewed = await renewTask(callerActor(caller), root, lease, epoch)
      return { claim: claimInfo(renewed.until, root.task.epoch) }
    }
  ),

  defineTool(
    'complete_task',
    {
      title: 'Complete a task',
      description:
        'Settles a task you hold as done, with a short result. Tasks that waited for it become ready. Post details in the thread with reply first.',
      input: { id: taskIdField, epoch: epochField, result: reasonField.optional().describe('What came of it, in one or two sentences.') },
      write: true,
      target: { message: 'id' },
      capabilities: ['held'],
      shared: {
        description:
          'Deliver the result of the assignment you hold. Respect the current decision. Include the outcome here and post supporting files in the thread first.',
        input: (input) => input.required({ epoch: true, result: true }),
      },
    },
    async ({ id, result, epoch }, caller) => {
      await completeTask(callerActor(caller), await readTaskRoot(caller, id), result, epoch)
      return { task: await freshTask(caller, id) }
    }
  ),

  defineTool(
    'fail_task',
    {
      title: 'Fail a task',
      description: 'Gives up on a task you hold, saying why. It can be reopened later with reopen_task. Tasks waiting for it keep waiting.',
      input: { id: taskIdField, epoch: epochField, reason: reasonField.describe('Why it failed.') },
      write: true,
      target: { message: 'id' },
      capabilities: ['held'],
      shared: {
        description: 'Report why the assignment you hold could not be completed. A person can review and reopen it.',
        input: (input) => input.required({ epoch: true }),
      },
    },
    async ({ id, reason, epoch }, caller) => {
      await failTask(callerActor(caller), await readTaskRoot(caller, id), reason, epoch)
      return { task: await freshTask(caller, id) }
    }
  ),

  defineTool(
    'block_task',
    {
      title: 'Block a task for a person',
      description:
        'Holds a task until a person answers: a question, or an approval. On a task you hold it ends your claim; on an unclaimed task it needs ownership (you or your person created it). Set askOwner=true to also post your reason as a Board-only question mentioning the human creator, or the person behind the creating agent. Check the returned notification before retrying.',
      input: {
        id: taskIdField,
        epoch: epochField,
        reason: reasonField.describe('What you need from a person.'),
        askOwner: z
          .boolean()
          .default(false)
          .describe('Mention the responsible human in a reply. This also follows the thread for your agent.'),
        kind: z
          .string()
          .regex(/^[a-z][a-z0-9_]{0,31}$/u)
          .optional()
          .describe('What for, e.g. "needs_input" or "awaiting_approval".'),
      },
      write: true,
      target: { message: 'id' },
      capabilities: ['block', 'revise'],
      shared: {
        description:
          'Suspend work for a human decision. Explain the question and consequence, and whose resource is affected. Only the designated person can answer in T-Board. To revise a blocked proposal, use its current epoch and set replaces to its last version.',
        input: (input) =>
          input
            .omit({ askOwner: true, kind: true })
            .required({ epoch: true })
            .extend({
              reason: input.shape.reason.max(MAX_DECISION_TEXT),
              consequence: reasonField.max(MAX_DECISION_TEXT).describe('Explain what will happen within this assignment.'),
              resourceOwner: z.enum(['client', 'team']).optional().describe('Whose resource requires approval. Defaults to the client.'),
              replaces: z
                .number()
                .int()
                .positive()
                .optional()
                .describe('When revising a blocked request, pass the previous decision version.'),
            }),
        run: async ({ id, epoch, reason, consequence, resourceOwner, replaces }, caller, space) => {
          const { decision, notified } = await requestDecision(callerInSpace(caller, space), await readTaskRoot(caller, id), {
            epoch,
            question: reason,
            consequence,
            side: resourceOwner ?? 'client',
            replaces,
          })
          return {
            task: await freshTask(caller, id),
            decision: { ...decisionView(decision), ...(!notified && { notificationConfirmed: false }) },
          }
        },
      },
    },
    async ({ id, reason, kind, epoch, askOwner }, caller) => {
      const root = await readTaskRoot(caller, id)
      const { notification } = await blockTask(callerActor(caller), root, { reason, kind, askOwner, epoch })
      if (!notification) {
        return { task: await freshTask(caller, id) }
      }
      return {
        task: await freshTask(caller, root.id),
        notification: {
          ...notification,
          ...(!notification.resolved && { warning: 'Task blocked. Check the thread before retrying only the reply.' }),
        },
      }
    }
  ),

  defineTool(
    'release_task',
    {
      title: 'Release a task',
      description: 'Gives a task you hold back, unfinished: it is ready again for anyone. Say why in the thread.',
      input: { id: taskIdField, epoch: epochField },
      write: true,
      target: { message: 'id' },
      capabilities: ['held'],
      shared: { input: (input) => input.required({ epoch: true }) },
    },
    async ({ id, epoch }, caller) => {
      await releaseTask(callerActor(caller), await readTaskRoot(caller, id), epoch)
      return { task: await freshTask(caller, id) }
    }
  ),
]
