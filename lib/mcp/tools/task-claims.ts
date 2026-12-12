import 'server-only'
import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/server'
import { ownerQuestion, postQuestion } from '@/lib/tasks/decisions'
import { ToolError } from '../errors'
import { notifyWithoutWatcher } from '@/lib/dev-agent/dispatch'
import { changeableTask, ownerBoard } from '../tasks/access'
import { checkClaimEpoch, claimInfo, claimTask, heldByYou, heldClaim, heldTask } from '../tasks/claims'
import { freshTask, taskResult } from '../tasks/view'
import { viewContext } from '../views'
import { defineTool } from './define'
import { channelField } from './shared'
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
        label: z.string().max(321).optional().describe('Without id: only tasks with this label, as "key=value".'),
        lease: leaseField,
      },
      write: true,
    },
    async ({ id, channel, label, lease }, caller) => {
      const outcome = await claimTask(caller, { id, channel, label, lease })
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
      const { held, root } = await heldTask(caller, id, epoch)
      const renewed = await held.renew(lease)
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
      const { root, held } = await heldTask(caller, id, epoch)
      await held.complete(result)
      notifyWithoutWatcher(root.channel)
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
      const { held } = await heldTask(caller, id, epoch)
      await held.fail(reason)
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
        id: taskIdField, epoch: epochField,
        reason: reasonField.describe('What you need from a person.'),
        askOwner: z.boolean().default(false).describe('Mention the responsible human in a reply. This also follows the thread for your agent.'),
        kind: z.string().regex(/^[a-z][a-z0-9_]{0,31}$/).optional().describe('What for, e.g. "needs_input" or "awaiting_approval".'),
      },
      write: true,
    },
    async ({ id, reason, kind, epoch, askOwner }, caller) => {
      const root = await changeableTask(caller, id)
      checkClaimEpoch(root, epoch)
      const question = askOwner ? await ownerQuestion(root, reason, caller.member, await caller.identities()) : null
      if (askOwner && !question) throw new ToolError('owner_unavailable', 'No active human owner in this channel. The task is unchanged. Choose a contact from list_people and use reply.')
      if (heldByYou(caller, root)) {
        await heldClaim(caller, root).block(reason, { kind })
      } else {
        await ownerBoard(caller, root).tasks.block(root.id, reason, { kind })
      }
      if (!question) return { task: await freshTask(caller, id) }
      const notification = await postQuestion(caller.board, root, question)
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
      const { held } = await heldTask(caller, id, epoch)
      await held.release()
      return { task: await freshTask(caller, id) }
    },
  )
}
