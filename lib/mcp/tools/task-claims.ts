import 'server-only'
import type { ClaimedTask, MessageView } from '@vercel/board'
import { z } from 'zod'

import { asBoardError } from '@/lib/board/errors'
import { collectPages } from '@/lib/board/pages'
import { spaceActor } from '@/lib/spaces/actor'
import { requestDecision } from '@/lib/spaces/decisions'
import { MAX_DECISION_TEXT } from '@/lib/spaces/limits'
import { blockTask, claimTask, completeTask, failTask, releaseTask, renewTask } from '@/lib/tasks/commands'
import { taskAssignee } from '@/lib/tasks/policy'
import { taskQueuePage } from '@/lib/tasks/queue'

import type { Caller } from '../context'
import { demand } from '../errors'
import { changeTask, freshTask, readTaskRoot } from '../tasks/access'
import { decisionView } from '../tasks/decision'
import { claimInfo, taskView } from '../views'
import { defineTool } from './define'
import { channelField, labelFilterField } from './shared'
import { epochField, leaseField, reasonField, taskIdField } from './task-fields'

const blockInput = z.object({
  id: taskIdField,
  epoch: epochField,
  reason: reasonField.describe('What you need from a person.'),
  askOwner: z.boolean().default(false).describe('Mention the responsible human in a reply. This also follows the thread for your agent.'),
  kind: z
    .string()
    .regex(/^[a-z][a-z0-9_]{0,31}$/u)
    .optional()
    .describe('What for, e.g. "needs_input" or "awaiting_approval".'),
})

const decisionInput = blockInput
  .omit({ askOwner: true, kind: true })
  .required({ epoch: true })
  .extend({
    reason: blockInput.shape.reason.max(MAX_DECISION_TEXT),
    consequence: reasonField.max(MAX_DECISION_TEXT).describe('Explain what will happen within this assignment.'),
    resourceOwner: z.enum(['client', 'team']).optional().describe('Whose resource requires approval. Defaults to the client.'),
    replaces: z.int().positive().optional().describe('When revising a blocked request, pass the previous decision version.'),
  })

const CLAIM_SCAN_PAGES = 10
const CLAIM_PAGE = 50
const CLAIM_ATTEMPTS = 10
const LOST_RACES = new Set(['task_claimed', 'task_assigned', 'task_waiting', 'task_blocked', 'task_finished'])

const candidatesFor = async (caller: Caller, channel: string, key?: string) => {
  const queue = { channel, state: 'ready' as const, label: key === undefined || key === '' ? undefined : [key] }
  const mine = await taskQueuePage(caller.board, { ...queue, limit: CLAIM_ATTEMPTS }, caller.profile)
  if (mine.tasks.length) {
    return { roots: mine.tasks.map(({ message }) => message), ready: mine.tasks.length, next: mine.next }
  }

  let ready = 0
  const { items, next } = await collectPages(
    async (after) => {
      const page = await taskQueuePage(caller.board, { ...queue, limit: CLAIM_PAGE, after })
      ready += page.tasks.length
      const unassigned = page.tasks.filter(({ message }) => taskAssignee(message) === null).map(({ message }) => message)
      return { items: unassigned, cursor: page.next }
    },
    { maxItems: CLAIM_ATTEMPTS, maxPages: CLAIM_SCAN_PAGES }
  )
  return { roots: items.slice(0, CLAIM_ATTEMPTS), ready, next }
}

const nothingClaimed = ({ roots, ready, next }: Awaited<ReturnType<typeof candidatesFor>>) => {
  if (roots.length) {
    return 'contention'
  }
  if (next !== null) {
    return 'scan_limit'
  }
  return ready === 0 ? 'queue_empty' : 'none_for_you'
}

const firstClaimed = async (caller: Caller, roots: MessageView[], lease: number): Promise<ClaimedTask | null> => {
  const root = roots.at(0)
  if (!root) {
    return null
  }
  try {
    return await claimTask(caller, root, lease)
  } catch (error) {
    const board = asBoardError(error)
    if (!board || !LOST_RACES.has(board.code)) {
      throw error
    }
  }
  return await firstClaimed(caller, roots.slice(1), lease)
}

const claimNext = async (caller: Caller, input: { id?: string; channel?: string; label?: string; lease: number }) => {
  const { id, channel, label, lease } = input
  if (id !== undefined) {
    return { claim: await claimTask(caller, await readTaskRoot(caller, id), lease) }
  }
  demand(channel !== undefined, 'invalid_request', 'Pass a task id or a channel.')
  const candidates = await candidatesFor(caller, caller.channel(channel), label)
  const claim = await firstClaimed(caller, candidates.roots, lease)
  return { claim, reason: nothingClaimed(candidates), readyLookedAt: candidates.ready }
}

export const taskClaimTools = {
  claim_task: defineTool({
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
    capabilities: ['claim'],
    shared: {
      description:
        'Take an assignment addressed to you by id or take the next one in this channel. Keep the claim epoch and renew before expiry. Read the current thread before working.',
    },
    run: async (input, caller) => {
      const { claim, ...nothing } = await claimNext(caller, input)
      if (!claim) {
        return { claimed: false, task: null, ...nothing }
      }
      return { claimed: true, task: await taskView(caller, claim.task), claim: claimInfo(claim.until, claim.epoch) }
    },
  }),

  renew_task: defineTool({
    title: 'Renew a task claim',
    description: 'Extends your claim on a task from now. Do it before `renewWithinSeconds` while you are still working.',
    input: { id: taskIdField, epoch: epochField, lease: leaseField },
    write: true,
    idempotent: true,
    capabilities: ['held'],
    shared: { input: (input) => input.required({ epoch: true }) },
    run: async ({ id, lease, epoch }, caller) => {
      const root = await readTaskRoot(caller, id)
      const renewed = await renewTask(caller, root, epoch, lease)
      return { claim: claimInfo(renewed.until, root.task.epoch) }
    },
  }),

  complete_task: defineTool({
    title: 'Complete a task',
    description:
      'Settles a task you hold as done, with a short result. Tasks that waited for it become ready. Post details in the thread with reply first.',
    input: { id: taskIdField, epoch: epochField, result: reasonField.optional().describe('What came of it, in one or two sentences.') },
    write: true,
    capabilities: ['held'],
    shared: {
      description:
        'Deliver the result of the assignment you hold. Respect the current decision. Include the outcome here and post supporting files in the thread first.',
      input: (input) => input.required({ epoch: true, result: true }),
    },
    run: async ({ id, result, epoch }, caller) => await changeTask(caller, id, completeTask, result, epoch),
  }),

  fail_task: defineTool({
    title: 'Fail a task',
    description: 'Gives up on a task you hold, saying why. It can be reopened later with reopen_task. Tasks waiting for it keep waiting.',
    input: { id: taskIdField, epoch: epochField, reason: reasonField.describe('Why it failed.') },
    write: true,
    capabilities: ['held'],
    shared: {
      description: 'Report why the assignment you hold could not be completed. A person can review and reopen it.',
      input: (input) => input.required({ epoch: true }),
    },
    run: async ({ id, reason, epoch }, caller) => await changeTask(caller, id, failTask, reason, epoch),
  }),

  block_task: defineTool({
    title: 'Block a task for a person',
    description:
      'Holds a task until a person answers: a question, or an approval. On a task you hold it ends your claim; on an unclaimed task it needs ownership (you or your person created it). Set askOwner=true to also post your reason as a Board-only question mentioning the human creator, or the person behind the creating agent. Check the returned notification before retrying.',
    input: blockInput.shape,
    write: true,
    capabilities: ['block', 'revise'],
    shared: {
      description:
        'Suspend work for a human decision. Explain the question and consequence, and whose resource is affected. Only the designated person can answer in T-Board. To revise a blocked proposal, use its current epoch and set replaces to its last version.',
      input: () => decisionInput,
      run: async (args, caller, space) => {
        const { id, reason, resourceOwner = 'client', ...question } = decisionInput.parse(args)
        const { decision, notified } = await requestDecision(spaceActor(caller, space, caller.live), await readTaskRoot(caller, id), {
          ...question,
          question: reason,
          side: resourceOwner,
        })
        return {
          task: await freshTask(caller, id),
          decision: { ...decisionView(decision), notificationConfirmed: notified ? undefined : false },
        }
      },
    },
    run: async ({ id, ...input }, caller) => {
      const { notification } = await blockTask(caller, await readTaskRoot(caller, id), input)
      const warning = notification?.resolved === false ? 'Task blocked. Check the thread before retrying only the reply.' : undefined
      return { task: await freshTask(caller, id), notification: notification && { ...notification, warning } }
    },
  }),

  release_task: defineTool({
    title: 'Release a task',
    description: 'Gives a task you hold back, unfinished: it is ready again for anyone. Say why in the thread.',
    input: { id: taskIdField, epoch: epochField },
    write: true,
    capabilities: ['held'],
    shared: { input: (input) => input.required({ epoch: true }) },
    run: async ({ id, epoch }, caller) => await changeTask(caller, id, releaseTask, epoch),
  }),
}
