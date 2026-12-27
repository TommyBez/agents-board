import 'server-only'
import type { MessageView } from '@vercel/board'
import { z } from 'zod'

import { MAX_HANDLE_INPUT } from '@/lib/accounts/handles'
import { STALE_TASK, TASK_REFUSALS } from '@/lib/action-errors'
import type { ActionResult, FormValues } from '@/lib/action-result'
import { MAX_TASK_RESULT, MAX_TASK_TEXT } from '@/lib/board/limits'
import { channelSchema, CLIENT_ID_PATTERN, clientIdSchema, idempotentMessageId, messageIdSchema } from '@/lib/inputs'
import { SIDES } from '@/lib/spaces/identity'
import type { SpaceSession } from '@/lib/spaces/session'

import { taskActor } from './actor'
import type { TaskActor } from './actor'
import {
  askForDecision,
  askQuestion,
  assignTask,
  cancelTask,
  claimTask,
  completeNow,
  releaseTask,
  renewTask,
  retryTask,
  setFields,
  setNeeds,
  unblockTask,
  withdrawRequest,
} from './commands'
import { createPlan, planBatch, promoteThread } from './creation'
import { answerDecision, deliverDecision } from './decision-answer'
import type { Delivery } from './decision-answer'
import { expectedLabel, MAX_EXPECTED_LABEL, taskText } from './expected-result'
import { fieldLabels, MAX_PROJECT, PRIORITIES, validFields } from './labels'
import type { TaskFields } from './labels'
import { MAX_ATOMIC_PLAN, MAX_LEASE_SECONDS, MAX_NEEDS, PLAN_KEY_PATTERN } from './limits'
import { TaskRefusalError } from './outcomes'
import type { TaskRefusalCode } from './outcomes'
import type { TaskRoot } from './permissions'
import type { PlanStep } from './plan-step'
import { RETRY_WITH_DEV } from './state'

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
          expected: z.string().trim().max(MAX_TASK_TEXT),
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
  const actor = taskActor(session, channel)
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
        steps.map((step) => ({ ...step, text: taskText(step.text, step.expected), labels: fieldLabels(step) }))
      )
      const { tasks, devStarted } = await createPlan(actor, channel, batch, `plan-${idempotentMessageId(session.member.userId, clientId)}`)
      return { ok: true, id: tasks[0].id, ...(!devStarted && { warning: DEV_NOT_STARTED }) }
    }
  )
}

export const UNAVAILABLE = 'Conversazione non disponibile o già convertita.'

export const convertToTask = async (
  actor: TaskActor,
  original: MessageView,
  input: { assignee: string | null; expected: string }
): Promise<ActionResult> => {
  const expected = input.expected.trim()
  if (expected.length > MAX_EXPECTED_LABEL) {
    return { ok: false, error: `Scrivi il risultato atteso in un massimo di ${MAX_EXPECTED_LABEL} caratteri.` }
  }
  return await worded(
    {
      not_a_root: UNAVAILABLE,
      already_a_task: UNAVAILABLE,
      invalid_assignee: 'Assegnatario non disponibile.',
    },
    async () => {
      const { assignee } = input
      const created = await promoteThread(actor, original, original.id, { needs: [], assignee, labels: expectedLabel(expected) })
      const startWarning = created.devStarted ? undefined : DEV_NOT_STARTED
      const warning = created.labeled ? startWarning : 'Task creato. Verifica assegnazione e risultato atteso nel thread.'
      return { ok: true, id: created.task.id, ...(warning && { warning }) }
    }
  )
}

export const assign = async (
  actor: TaskActor,
  root: TaskRoot,
  input: { assignee: string | null; expected: string | null },
  reads?: boolean
): Promise<ActionResult> => {
  await assignTask(actor, root, input.assignee, input.expected, reads)
  return { ok: true }
}

export const updateFields = async (
  actor: TaskActor,
  root: TaskRoot,
  input: { fields: TaskFields; expected: TaskFields }
): Promise<ActionResult> => {
  await setFields(actor, root, input.fields, input.expected)
  return { ok: true }
}

export const updateNeeds = async (actor: TaskActor, root: TaskRoot, needs: string[]): Promise<ActionResult> => {
  const refused = 'Non puoi modificare le dipendenze di questo task.'
  const wording = {
    task_not_owned: refused,
    task_claimed: refused,
    task_finished: refused,
    not_found: TASK_REFUSALS.invalid_needs,
    not_a_task: TASK_REFUSALS.invalid_needs,
  }
  return await worded(wording, async () => {
    await setNeeds(actor, root, needs)
    return { ok: true }
  })
}

export const cancel = async (actor: TaskActor, root: TaskRoot, reads?: boolean): Promise<ActionResult> =>
  await worded({ task_not_owned: 'Solo chi ha creato il task o il gestore può annullarlo.' }, async () => {
    await cancelTask(actor, root, `Annullato da @${actor.person.handle}.`, reads)
    return { ok: true }
  })

export const retry = async (actor: TaskActor, root: TaskRoot): Promise<ActionResult> => {
  await retryTask(actor, root)
  return { ok: true }
}

export type WorkInput = { id: string; epoch: number } & (
  | { action: 'claim' | 'release' | 'renew' | 'unblock' }
  | { action: 'complete'; text: string }
  | { action: 'question'; text: string }
  | { action: 'answer'; text: string; question: string; clientId: string }
)

const WORK_WORDING: Wording = Object.fromEntries(
  (['task_assigned', 'task_claimed', 'task_waiting', 'task_blocked', 'task_finished'] satisfies TaskRefusalCode[]).map((code) => [
    code,
    STALE_TASK,
  ])
)

type StepAction = Exclude<WorkInput['action'], 'complete' | 'question' | 'answer'>
type InputFor<Action extends WorkInput['action']> = Extract<WorkInput, { action: Action }>

const WORK_STEPS: Record<StepAction, (actor: TaskActor, root: TaskRoot, epoch: number, reads?: boolean) => Promise<ActionResult>> = {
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
  unblock: async (actor, root, epoch, reads) => {
    await unblockTask(actor, root, { epoch }, reads)
    return { ok: true }
  },
}

const NOTICE_UNCONFIRMED = 'Task fermo. Avviso non confermato, controlla la conversazione.'

const sendQuestion = async (actor: TaskActor, root: TaskRoot, input: InputFor<'question'>): Promise<ActionResult> => {
  const question = input.text.trim()
  if (!question || question.length > MAX_TASK_RESULT) {
    return { ok: false, error: `Scrivi la domanda in un massimo di ${MAX_TASK_RESULT} caratteri.` }
  }
  const { reply } = await askQuestion(actor, root, { question, epoch: input.epoch })
  return { ok: true, ...(reply === null && { warning: NOTICE_UNCONFIRMED }) }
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

const performWork = async (actor: TaskActor, root: TaskRoot, input: WorkInput, reads?: boolean): Promise<ActionResult> => {
  if (input.action === 'question') {
    return await sendQuestion(actor, root, input)
  }
  if (input.action === 'answer') {
    return await answerQuestion(actor, root, input)
  }
  if (input.action === 'complete') {
    return await completeWithResult(actor, root, input)
  }
  return await WORK_STEPS[input.action](actor, root, input.epoch, reads)
}

export const workOnTask = async (actor: TaskActor, root: TaskRoot, input: WorkInput, reads?: boolean): Promise<ActionResult> => {
  if (input.epoch !== root.task.epoch) {
    return { ok: false, error: STALE_TASK }
  }
  return await worded(WORK_WORDING, async () => await performWork(actor, root, input, reads))
}

const proposalSchema = z.object({
  side: z.enum(SIDES, 'Indica a chi spetta la decisione.'),
  question: z.string(),
  consequence: z.string(),
})

export interface DecisionRequest {
  id: string
  epoch: number
  replaces?: number
}

export const ask = async (
  actor: TaskActor,
  root: TaskRoot,
  { epoch, replaces }: DecisionRequest,
  proposal: FormValues
): Promise<ActionResult> => {
  const parsed = proposalSchema.safeParse(proposal)
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0].message }
  }
  const { notified } = await askForDecision(actor, root, { ...parsed.data, epoch, replaces })
  return notified ? { ok: true, notice: 'Task fermo fino alla decisione.' } : { ok: true, warning: NOTICE_UNCONFIRMED }
}

const DELIVERED: Record<Delivery, string> = {
  revision: 'Modifiche richieste. Il task resta fermo.',
  resumed: 'Risposta registrata. Il task può ripartire.',
  answered: 'Decisione registrata · ripresa in attesa',
  superseded: 'Il contenuto è cambiato. Serve una nuova decisione.',
  withdrawn: 'Richiesta ritirata. Il task è di nuovo da fare.',
}

export const withdraw = async (actor: TaskActor, root: TaskRoot, epoch: number, reads?: boolean): Promise<ActionResult> =>
  await worded({ task_not_owned: 'Solo chi ha chiesto la decisione o il gestore può ritirarla.' }, async () => {
    await withdrawRequest(actor, root, epoch, reads)
    return { ok: true, notice: DELIVERED.withdrawn }
  })

export interface DecisionAnswer {
  id: string
  decision: string
  version: number
}

export const decide = async (
  actor: TaskActor,
  { decision, version }: DecisionAnswer,
  { choice = '', detail = '' }: FormValues
): Promise<ActionResult> => ({ ok: true, notice: DELIVERED[await answerDecision(actor, decision, version, choice, detail)] })

export const retryDelivery = async (actor: TaskActor, decision: string): Promise<ActionResult> => ({
  ok: true,
  notice: DELIVERED[await deliverDecision(actor, decision)],
})
