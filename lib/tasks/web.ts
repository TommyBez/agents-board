import 'server-only'
import { z } from 'zod'

import { MAX_HANDLE_INPUT } from '@/lib/accounts/handles'
import { STALE_TASK, TASK_REFUSALS } from '@/lib/action-errors'
import type { ActionResult } from '@/lib/action-result'
import { MAX_TASK_RESULT, MAX_TASK_TEXT } from '@/lib/board/limits'
import { scopedBoard } from '@/lib/board/scope'
import { readableRoot } from '@/lib/board/threads'
import { listExternalAgentIdentities } from '@/lib/external-agents'
import { channelSchema, CLIENT_ID_PATTERN, clientIdSchema, idempotentMessageId, messageIdSchema } from '@/lib/inputs'
import { withExactMentions } from '@/lib/spaces/directory'
import type { SpaceSession } from '@/lib/spaces/session'

import {
  assignTask,
  blockTask,
  cancelTask,
  claimTask,
  completeNow,
  releaseTask,
  renewTask,
  retryTask,
  setFields,
  setNeeds,
  unblockTask,
} from './commands'
import type { TaskActor } from './commands'
import { createPlan, planBatch, promoteThread } from './creation'
import { internalActor } from './internal'
import { fieldLabels, MAX_PROJECT, PRIORITIES, validFields } from './labels'
import type { TaskFields } from './labels'
import { MAX_ATOMIC_PLAN, MAX_LEASE_SECONDS, MAX_NEEDS, PLAN_KEY_PATTERN } from './limits'
import { TaskRefusalError } from './outcomes'
import type { TaskRefusalCode } from './outcomes'
import type { PlanStep } from './plan-step'
import type { TaskRoot } from './policy'
import { RETRY_WITH_DEV } from './state'

const memberActor = ({ member, space, access, agents }: SpaceSession, channel: string): TaskActor => {
  let known: ReturnType<typeof listExternalAgentIdentities> | undefined
  const identities = async () => await (known ??= listExternalAgentIdentities(space.id))
  return internalActor(
    {
      profile: member.handle,
      person: member,
      board: scopedBoard(access, member.handle, true, channel),
      identities,
      writeText: async (path, text) => await withExactMentions(text, space, access.at(path), { agents, identities }),
    },
    access.recheck,
    agents
  )
}

type Wording = Partial<Record<TaskRefusalCode, string>>

const worded = async (wording: Wording, run: () => Promise<ActionResult>): Promise<ActionResult> => {
  try {
    return await run()
  } catch (error) {
    const override = error instanceof TaskRefusalError ? wording[error.code] : undefined
    if (override === undefined) {
      throw error
    }
    return { ok: false, error: override }
  }
}

const planSchema = z.object({
  channel: channelSchema,
  clientId: clientIdSchema,
  steps: z
    .array(
      z
        .object({
          key: z.string().regex(PLAN_KEY_PATTERN),
          text: z.string().trim().min(1).max(MAX_TASK_TEXT),
          assignee: z.string().min(1).max(MAX_HANDLE_INPUT).nullable(),
          needs: z.array(messageIdSchema).max(MAX_NEEDS),
          priority: z.enum(PRIORITIES),
          project: z.string().trim().max(MAX_PROJECT),
          due: z.string().max(10),
        })
        .refine(validFields)
    )
    .min(1)
    .max(MAX_ATOMIC_PLAN),
})

export interface PlanInput {
  channel: string
  clientId: string
  steps: PlanStep[]
}

const DEV_NOT_STARTED = `Attività salvate. Per avviare Dev usa «${RETRY_WITH_DEV}» appena il task è pronto.`

export const planTasks = async (input: PlanInput, session: SpaceSession): Promise<ActionResult> => {
  const parsed = planSchema.safeParse(input)
  if (!parsed.success) {
    return { ok: false, error: 'Controlla testo, scadenze e dipendenze del piano.' }
  }
  const { clientId, steps } = parsed.data
  const channel = session.access.named(parsed.data.channel)?.path
  if (channel === undefined) {
    return { ok: false, error: 'Canale non trovato.' }
  }
  const actor = memberActor(session, channel)
  return await worded(
    {
      invalid_assignee: 'Una persona o un agente non è più disponibile in questo canale.',
      invalid_needs: 'Puoi scegliere solo altre attività dello stesso canale.',
      not_found: 'Puoi scegliere solo altre attività dello stesso canale.',
      not_a_task: 'Puoi scegliere solo altre attività dello stesso canale.',
      need_is_reply: 'Puoi scegliere solo altre attività dello stesso canale.',
      need_in_other_channel: 'Puoi scegliere solo altre attività dello stesso canale.',
    },
    async () => {
      const batch = await planBatch(
        actor,
        channel,
        steps.map((step) => ({ ...step, labels: fieldLabels(step) }))
      )
      const { tasks, devStarted } = await createPlan(actor, channel, batch, `plan-${idempotentMessageId(session.member.userId, clientId)}`)
      return { ok: true, id: tasks[0].id, ...(!devStarted && { warning: DEV_NOT_STARTED }) }
    }
  )
}

const UNAVAILABLE = 'Conversazione non disponibile o già convertita.'

export const convertToTask = async (input: { id: string; assignee: string | null }, session: SpaceSession): Promise<ActionResult> => {
  const original = await readableRoot(input.id, session.access)
  if (!original) {
    return { ok: false, error: UNAVAILABLE }
  }
  return await worded(
    {
      not_a_root: UNAVAILABLE,
      already_a_task: UNAVAILABLE,
      invalid_assignee: 'Assegnatario non disponibile.',
      dev_needs_admin: 'Dev può ricevere solo istruzioni scritte da te.',
    },
    async () => {
      const created = await promoteThread(memberActor(session, original.channel), original, input.id, {
        needs: [],
        assignee: input.assignee,
      })
      const startWarning = created.devStarted ? undefined : DEV_NOT_STARTED
      const warning = created.labeled ? startWarning : 'Task creato. Verifica l’assegnazione nel thread.'
      return { ok: true, id: created.task.id, ...(warning && { warning }) }
    }
  )
}

export const assign = async (
  root: TaskRoot,
  input: { assignee: string | null; expected: string | null },
  session: SpaceSession
): Promise<ActionResult> => {
  await assignTask(memberActor(session, root.channel), root, input.assignee, input.expected)
  return { ok: true }
}

export const updateFields = async (
  root: TaskRoot,
  input: { fields: TaskFields; expected: TaskFields },
  session: SpaceSession
): Promise<ActionResult> => {
  await setFields(memberActor(session, root.channel), root, input.fields, input.expected)
  return { ok: true }
}

export const updateNeeds = async (root: TaskRoot, needs: string[], session: SpaceSession): Promise<ActionResult> => {
  const refused = 'Non puoi modificare le dipendenze di questo task.'
  const wording = {
    task_not_owned: refused,
    task_claimed: refused,
    task_finished: refused,
    not_found: TASK_REFUSALS.invalid_needs,
    not_a_task: TASK_REFUSALS.invalid_needs,
  }
  return await worded(wording, async () => {
    await setNeeds(memberActor(session, root.channel), root, needs)
    return { ok: true }
  })
}

export const cancel = async (root: TaskRoot, session: SpaceSession): Promise<ActionResult> =>
  await worded({ task_not_owned: 'Solo chi ha creato il task può annullarlo.' }, async () => {
    await cancelTask(memberActor(session, root.channel), root, `Annullato da @${session.member.handle}.`)
    return { ok: true }
  })

export const retry = async (root: TaskRoot, session: SpaceSession): Promise<ActionResult> => {
  await retryTask(memberActor(session, root.channel), root)
  return { ok: true }
}

export type WorkInput = { id: string; epoch: number } & (
  | { action: 'claim' | 'release' | 'renew' | 'unblock' }
  | { action: 'complete'; text: string }
  | { action: 'block'; text: string; askOwner?: boolean }
  | { action: 'answer'; text: string; question: string; clientId: string }
)

const WORK_WORDING: Wording = Object.fromEntries(
  (['task_assigned', 'task_claimed', 'task_waiting', 'task_blocked', 'task_finished'] satisfies TaskRefusalCode[]).map((code) => [
    code,
    STALE_TASK,
  ])
)

type StepAction = Exclude<WorkInput['action'], 'complete' | 'block' | 'answer'>
type InputFor<Action extends WorkInput['action']> = Extract<WorkInput, { action: Action }>

const WORK_STEPS: Record<StepAction, (actor: TaskActor, root: TaskRoot, epoch: number) => Promise<ActionResult>> = {
  claim: async (actor, root) => {
    if (root.task.state !== 'ready') {
      return { ok: false, error: STALE_TASK }
    }
    await claimTask(actor, root, MAX_LEASE_SECONDS)
    return { ok: true }
  },
  renew: async (actor, root, epoch) => {
    await renewTask(actor, root, MAX_LEASE_SECONDS, epoch)
    return { ok: true }
  },
  release: async (actor, root, epoch) => {
    await releaseTask(actor, root, epoch)
    return { ok: true }
  },
  unblock: async (actor, root, epoch) => {
    await unblockTask(actor, root, { epoch })
    return { ok: true }
  },
}

const blockWithReason = async (actor: TaskActor, root: TaskRoot, input: InputFor<'block'>): Promise<ActionResult> => {
  const reason = input.text.trim()
  if (!reason || reason.length > MAX_TASK_RESULT) {
    return { ok: false, error: 'Indica cosa serve per procedere.' }
  }
  const { notification } = await blockTask(actor, root, { reason, kind: 'needs_input', askOwner: input.askOwner, epoch: input.epoch })
  if (notification && !notification.resolved) {
    return { ok: true, warning: 'Task bloccato. Avviso non confermato, controlla la conversazione.' }
  }
  return { ok: true }
}

const ANSWERED: Record<Awaited<ReturnType<typeof unblockTask>>['outcome'], ActionResult> = {
  unblocked: { ok: true },
  changed: { ok: true, warning: 'Risposta inviata. Il task è cambiato, verifica lo stato prima di sbloccarlo.' },
  unconfirmed: { ok: true, warning: 'Risposta inviata. Verifica lo stato del task e, se necessario, sbloccalo.' },
}

const answerQuestion = async (actor: TaskActor, root: TaskRoot, input: InputFor<'answer'>): Promise<ActionResult> => {
  if (root.task.blocked?.reason !== input.question) {
    return { ok: false, error: STALE_TASK }
  }
  const text = input.text.trim()
  if (!text || text.length > MAX_TASK_RESULT || !CLIENT_ID_PATTERN.test(input.clientId)) {
    return { ok: false, error: 'Controlla la risposta.' }
  }
  const answer = { id: idempotentMessageId(actor.person.userId, input.clientId), text }
  const { outcome } = await unblockTask(actor, root, { epoch: input.epoch, answer })
  return ANSWERED[outcome]
}

const completeWithResult = async (actor: TaskActor, root: TaskRoot, input: InputFor<'complete'>): Promise<ActionResult> => {
  const result = input.text.trim() || `Fatto da @${actor.person.handle}.`
  if (result.length > MAX_TASK_RESULT) {
    return { ok: false, error: 'Accorcia il risultato.' }
  }
  await completeNow(actor, root, result, input.epoch)
  return { ok: true }
}

const performWork = async (actor: TaskActor, root: TaskRoot, input: WorkInput): Promise<ActionResult> => {
  if (input.action === 'block') {
    return await blockWithReason(actor, root, input)
  }
  if (input.action === 'answer') {
    return await answerQuestion(actor, root, input)
  }
  if (input.action === 'complete') {
    return await completeWithResult(actor, root, input)
  }
  return await WORK_STEPS[input.action](actor, root, input.epoch)
}

export const workOnTask = async (root: TaskRoot, session: SpaceSession, input: WorkInput): Promise<ActionResult> => {
  if (input.epoch !== root.task.epoch) {
    return { ok: false, error: STALE_TASK }
  }
  const actor = memberActor(session, root.channel)
  return await worded(WORK_WORDING, async () => await performWork(actor, root, input))
}
