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
    if (!(await settle(workspace.turn, { action: 'block', kind: AWAITING_APPROVAL, text: 'In attesa del referente.' }))) {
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
  return { ok: true, version, waitsFor: handle, ...(!notified && { warning: `Avvisa @${handle} con board__reply.` }) }
}

const withdraw = async ({ db, workspace, channel, root, last }: Stop, team: Board) => {
  if (!isStopped(root) || last?.requestedBy !== DEV_PROFILE) {
    return { ok: false, error: 'Questo task non aspetta una decisione chiesta da te.' }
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
    'Ferma il task finché il referente della parte che scegli non decide dal web. Usalo quando serve un’autorizzazione che resti agli atti.',
    'Se il referente chiede modifiche o la richiesta scade, richiamalo con la nuova proposta.',
    'Con withdraw ritiri la richiesta e il task riparte.',
    'Poi chiudi il turno con board__no_reply: la domanda è già nel thread.',
  ].join(' '),
  label: { start: ({ withdraw: withdraws }) => (withdraws ? 'Ritira la richiesta' : 'Chiede una decisione') },
  inputSchema: z.object({
    side: z.enum(SIDES).optional().describe('Di quale parte serve l’autorizzazione.'),
    question: proposalText.describe('Che cosa deve decidere il referente.'),
    consequence: proposalText.describe('Che cosa succede se conferma.'),
    withdraw: z.boolean().default(false).describe('Ritira la richiesta in corso, senza altri campi.'),
  }),
  async execute({ side, question, consequence, withdraw: withdraws }, ctx) {
    const proposal =
      !withdraws && side !== undefined && question !== undefined && consequence !== undefined ? { side, question, consequence } : null
    if (!withdraws && !proposal) {
      return { ok: false, error: 'Indica side, question e consequence, oppure withdraw.' }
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
