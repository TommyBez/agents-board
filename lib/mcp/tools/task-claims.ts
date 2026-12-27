import 'server-only'
import { z } from 'zod'

import { SIDES } from '@/lib/spaces/identity'
import { askForDecision, askQuestion, completeTask, failTask, releaseTask, renewTask, withdrawRequest } from '@/lib/tasks/commands'
import { MAX_DECISION_TEXT } from '@/lib/tasks/limits'

import { ToolError } from '../errors'
import { callerActor, readTaskRoot } from '../tasks/access'
import { claimInfo, claimNext } from '../tasks/claims'
import { decisionView } from '../tasks/decision'
import { freshTask, taskResult } from '../tasks/view'
import { viewContext } from '../views'
import { defineTool } from './define'
import { channelField, labelFilterField } from './shared'
import { epochField, leaseField, reasonField, taskIdField } from './task-fields'

const decisionField = reasonField.max(MAX_DECISION_TEXT)

export const taskClaimTools = [
  defineTool(
    'claim_task',
    {
      title: 'Claim a task',
      description:
        'Takes a task to work on: by id, or from a channel\'s queue (optionally with a label): the oldest ready task assigned to you first, then the oldest unassigned one (tasks assigned to someone else are left to them). The claim is a lease: post progress with reply and renew_task before `renewWithinSeconds` (a reply does not renew it), then settle it with complete_task, fail_task, block_task, request_decision or release_task, always with the same "as". From a queue, claimed=false comes with a `reason`: "queue_empty" (nothing ready), "none_for_you" (ready tasks are all assigned to others), "contention" (others were faster: try again), or "scan_limit" (the first tasks looked at were not claimable: narrow with a label).',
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
      title: 'Ask a question and stop a task',
      description:
        'Stops a task with a free question and notifies the person who should answer: whoever created the task, or the space manager. On a task you hold it ends your claim; on an unclaimed task you, or the person you act for, must have created it. The creator or the manager answers and unblocks. For an authorization that must stay on record use request_decision.',
      input: { id: taskIdField, epoch: epochField, question: reasonField.describe('What you need to know.') },
      write: true,
      target: { message: 'id' },
      capabilities: ['question'],
      shared: { input: (input) => input.required({ epoch: true }) },
    },
    async ({ id, epoch, question }, caller) => {
      const { waitsFor, reply } = await askQuestion(callerActor(caller), await readTaskRoot(caller, id), { question, epoch })
      return {
        task: await freshTask(caller, id),
        notification: {
          waitsFor,
          reply,
          ...(reply === null && {
            warning: 'Task stopped, question not posted. Post it with reply, mentioning waitsFor. Do not call block_task again.',
          }),
        },
      }
    }
  ),

  defineTool(
    'request_decision',
    {
      title: 'Request a formal decision',
      description:
        'Stops a task you hold until the designated person of a side decides, in person, in the web app. State the question and what happens if they confirm. While they evaluate it the task cannot be edited, reassigned or unblocked. If they ask for changes, or seven days pass, submit a new version with replaces set to the last one, or withdraw it with withdraw=true: the task becomes ready again. Nobody can answer through MCP.',
      input: {
        id: taskIdField,
        epoch: z.number().int().nonnegative().describe('The current epoch of the task: claim.epoch, or task.epoch once it is stopped.'),
        side: z.enum(SIDES).optional().describe('Whose authorization is needed. Interno has only the team side.'),
        question: decisionField.optional().describe('What you ask them to authorize.'),
        consequence: decisionField.optional().describe('What happens if they confirm.'),
        replaces: z.number().int().positive().optional().describe('For a new version: the version it replaces.'),
        withdraw: z.boolean().default(false).describe('Withdraw the current request instead of submitting one.'),
      },
      write: true,
      target: { message: 'id' },
      capabilities: ['ask', 'withdraw'],
      shared: {},
    },
    async ({ id, epoch, side, question, consequence, replaces, withdraw }, caller) => {
      const [actor, root] = [callerActor(caller), await readTaskRoot(caller, id)]
      if (withdraw) {
        await withdrawRequest(actor, root, epoch)
        return { task: await freshTask(caller, id) }
      }
      if (side === undefined || question === undefined || consequence === undefined) {
        throw new ToolError('invalid_request', 'Pass side, question and consequence, or withdraw=true.')
      }
      const { decision, notified } = await askForDecision(actor, root, { epoch, side, question, consequence, replaces })
      return {
        task: await freshTask(caller, id),
        decision: { ...decisionView(decision), ...(!notified && { notificationConfirmed: false }) },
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
