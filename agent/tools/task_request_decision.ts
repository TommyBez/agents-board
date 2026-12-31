import type { Board } from '@vercel/board'
import { defineTool } from 'eve/tools'
import { z } from 'zod'

import { TASK_REFUSALS } from '../../lib/action-errors'
import { DEV_PROFILE } from '../../lib/agents'
import type { Database } from '../../lib/db/database'
import { handTask } from '../../lib/dev-agent/records'
import type { ClaimRecord } from '../../lib/dev-agent/records'
import { SIDES } from '../../lib/spaces/identity'
import { askDecision, currentDecision, withdrawDecision } from '../../lib/tasks/decisions'
import type { Asker, Decision, Proposal } from '../../lib/tasks/decisions'
import { MAX_DECISION_TEXT } from '../../lib/tasks/limits'
import { TaskRefusalError } from '../../lib/tasks/outcomes'
import { isStopped, isTaskRoot } from '../../lib/tasks/permissions'
import type { TaskRoot } from '../../lib/tasks/permissions'
import { AWAITING_APPROVAL, currentTask } from '../../lib/tasks/state'
import { appClient } from '../lib/board'
import { claimForTurn, settle } from '../lib/claims'
import { database } from '../lib/db'
import { withMentions } from '../lib/recipients'
import type { DevChannel } from '../lib/standing'
import { NOT_YOURS } from '../lib/task-tools'
import { openWorkspace, threadIn } from '../lib/workspace'
import type { Workspace } from '../lib/workspace'

interface Stop {
  db: Database
  workspace: Workspace
  channel: DevChannel
  root: TaskRoot
  last: Decision | undefined
}

const askerFor = ({ db, workspace, channel }: Stop, claim: ClaimRecord | null): Asker => ({
  db,
  board: workspace.dev(channel),
  spaceId: channel.organizationId,
  profile: DEV_PROFILE,
  mine: (author) => author === DEV_PROFILE,
  holds: ({ task }) => claim?.epoch === task.epoch,
  async hold() {
    if (!(await settle(workspace.turn, { action: 'block', kind: AWAITING_APPROVAL, text: 'Waiting for the contact.' }))) {
      throw new TaskRefusalError('claim_not_held')
    }
  },
  writeText: async (_channel, text) => await withMentions(workspace, channel, text),
})

const ask = async (stop: Stop, proposal: Pick<Proposal, 'side' | 'question' | 'consequence'>) => {
  const { root, last, workspace } = stop
  const { decision, notified } = await askDecision(askerFor(stop, await claimForTurn(workspace.turn)), root, {
    ...proposal,
    epoch: root.task.epoch,
    replaces: isStopped(root) ? last?.version : undefined,
  })
  const { version, handle } = decision
  return { ok: true, version, waitsFor: handle, ...(!notified && { warning: `Notify @${handle} with board__reply.` }) }
}

const withdraw = async ({ db, workspace, channel, root, last }: Stop, team: Board) => {
  if (!isStopped(root) || last?.requestedBy !== DEV_PROFILE) {
    return { ok: false, error: 'This task is not waiting for a decision you asked for.' }
  }
  await handTask(db, {
    userId: workspace.turn.giver.userId,
    taskId: root.id,
    channel: root.channel,
    taskEpoch: root.task.epoch,
  })
  await withdrawDecision(db, team, channel.organizationId, root.id)
  return { ok: true }
}

const refusal = (error: unknown) => {
  if (!(error instanceof TaskRefusalError)) {
    throw error
  }
  return error.code === 'claim_not_held' ? NOT_YOURS : { ok: false, error: TASK_REFUSALS[error.code] }
}

const proposalText = z.string().trim().min(1).max(MAX_DECISION_TEXT).optional()

export default defineTool({
  description: [
    'Stops the task until the contact of the side you choose decides on the web. Use it when you need an authorization that stays on record.',
    'If the contact asks for changes or the request expires, call it again with the new proposal.',
    'With withdraw you withdraw the request and the task restarts.',
    'Then end the turn with board__no_reply: the question is already in the thread.',
  ].join(' '),
  label: { start: ({ withdraw: withdraws }) => (withdraws ? 'Withdraws the request' : 'Asks for a decision') },
  inputSchema: z.object({
    side: z.enum(SIDES).optional().describe('Which side needs the authorization.'),
    question: proposalText.describe('What the contact needs to decide.'),
    consequence: proposalText.describe('What happens if they confirm.'),
    withdraw: z.boolean().default(false).describe('Withdraw the pending request, with no other fields.'),
  }),
  async execute({ side, question, consequence, withdraw: withdraws }, ctx) {
    const proposal =
      !withdraws && side !== undefined && question !== undefined && consequence !== undefined ? { side, question, consequence } : null
    if (!withdraws && !proposal) {
      return { ok: false, error: 'Provide side, question and consequence, or withdraw.' }
    }
    const [db, team, workspace] = await Promise.all([database(), appClient(), openWorkspace(ctx)])
    const { message, channel } = await threadIn(workspace, workspace.turn.thread, { limit: 1 })
    const root = currentTask(message)
    if (!isTaskRoot(root)) {
      return NOT_YOURS
    }
    const stop = { db, workspace, channel, root, last: await currentDecision(db, channel.organizationId, root.id) }
    try {
      return proposal ? await ask(stop, proposal) : await withdraw(stop, team)
    } catch (error) {
      return refusal(error)
    }
  },
})
