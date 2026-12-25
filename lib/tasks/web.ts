import 'server-only'
import { z } from 'zod'

import { MAX_HANDLE_INPUT } from '@/lib/accounts/handles'
import type { ActionResult } from '@/lib/action-result'
import { team } from '@/lib/board'
import { MAX_TASK_RESULT, MAX_TASK_TEXT } from '@/lib/board/limits'
import { readableRoot } from '@/lib/board/threads'
import { channelAccess, INTERNAL_SCOPE } from '@/lib/channels/visibility'
import { db } from '@/lib/db'
import { listExternalAgentIdentities } from '@/lib/external-agents'
import { channelSchema, CLIENT_ID_PATTERN, clientIdSchema, idempotentMessageId, messageIdSchema } from '@/lib/inputs'
import { withExactMentions } from '@/lib/people'
import { ensure, RefusalError, REFUSALS, STALE_TASK } from '@/lib/refusals'
import type { RefusalCode } from '@/lib/refusals'
import { demand } from '@/lib/user-error'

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
import { MAX_ATOMIC_PLAN, MAX_NEEDS, PLAN_KEY_PATTERN } from './limits'
import type { TaskPerson, TaskRoot } from './policy'
import { RETRY_WITH_DEV } from './state'

const memberActor = (member: TaskPerson): TaskActor => {
  let identities: ReturnType<typeof listExternalAgentIdentities> | undefined
  return internalActor({
    profile: member.handle,
    person: member,
    board: team.as(member.handle),
    identities: async () => await (identities ??= listExternalAgentIdentities(INTERNAL_SCOPE.organizationId)),
    writeText: async (channel, text) => await withExactMentions(text, member, channel),
  })
}

const refusedAs = async (wording: Partial<Record<RefusalCode, string>>, change: () => Promise<ActionResult>): Promise<ActionResult> => {
  try {
    return await change()
  } catch (error) {
    if (error instanceof RefusalError) {
      return { ok: false, error: wording[error.code] ?? REFUSALS[error.code] }
    }
    throw error
  }
}

const done = async (change: Promise<unknown>): Promise<ActionResult> => {
  await change
  return { ok: true }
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

export type PlanInput = z.input<typeof planSchema>

const DEV_NOT_STARTED = `Attività salvate. Per avviare Dev usa «${RETRY_WITH_DEV}» appena il task è pronto.`

export const planTasks = async (input: PlanInput, member: TaskPerson): Promise<ActionResult> => {
  const parsed = planSchema.safeParse(input)
  demand(parsed.success, 'Controlla testo, scadenze e dipendenze del piano.')
  const { channel, clientId, steps } = parsed.data
  const actor = memberActor(member)
  return await refusedAs(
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
      const { tasks, devStarted } = await createPlan(actor, channel, batch, `plan-${idempotentMessageId(member.userId, clientId)}`)
      return { ok: true, id: tasks[0].id, ...(!devStarted && { warning: DEV_NOT_STARTED }) }
    }
  )
}

const UNAVAILABLE = 'Conversazione non disponibile o già convertita.'

export const convertToTask = async (input: { id: string; assignee: string | null }, member: TaskPerson): Promise<ActionResult> => {
  const original = await readableRoot(input.id, await channelAccess(db, member.userId, INTERNAL_SCOPE))
  demand(original, UNAVAILABLE)
  return await refusedAs(
    {
      not_a_root: UNAVAILABLE,
      already_a_task: UNAVAILABLE,
      invalid_assignee: 'Assegnatario non disponibile.',
      dev_needs_admin: 'Dev può ricevere solo istruzioni scritte da te.',
    },
    async () => {
      const created = await promoteThread(memberActor(member), original, input.id, { needs: [], assignee: input.assignee })
      const startWarning = created.devStarted ? undefined : DEV_NOT_STARTED
      const warning = created.labeled ? startWarning : 'Task creato. Verifica l’assegnazione nel thread.'
      return { ok: true, id: created.task.id, ...(warning && { warning }) }
    }
  )
}

export const assign = async (
  root: TaskRoot,
  { assignee, expected }: { assignee: string | null; expected: string | null },
  member: TaskPerson
): Promise<ActionResult> => await done(assignTask(memberActor(member), root, assignee, expected))

export const updateFields = async (
  root: TaskRoot,
  { fields, expected }: { fields: TaskFields; expected: TaskFields },
  member: TaskPerson
): Promise<ActionResult> => await done(setFields(memberActor(member), root, fields, expected))

export const updateNeeds = async (root: TaskRoot, needs: string[], member: TaskPerson): Promise<ActionResult> => {
  const refused = 'Non puoi modificare le dipendenze di questo task.'
  return await refusedAs(
    {
      task_not_owned: refused,
      task_claimed: refused,
      task_finished: refused,
      not_found: REFUSALS.invalid_needs,
      not_a_task: REFUSALS.invalid_needs,
    },
    async () => await done(setNeeds(memberActor(member), root, needs))
  )
}

export const cancel = async (root: TaskRoot, member: TaskPerson): Promise<ActionResult> =>
  await refusedAs(
    { task_not_owned: 'Solo chi ha creato il task può annullarlo.' },
    async () => await done(cancelTask(memberActor(member), root, `Annullato da @${member.handle}.`))
  )

export const retry = async (root: TaskRoot, member: TaskPerson): Promise<ActionResult> => await done(retryTask(memberActor(member), root))

export type WorkInput = { id: string; epoch: number } & (
  | { action: 'claim' | 'release' | 'renew' | 'unblock' }
  | { action: 'complete'; text: string }
  | { action: 'block'; text: string; askOwner?: boolean }
  | { action: 'answer'; text: string; question: string; clientId: string }
)

type StepAction = Exclude<WorkInput['action'], 'complete' | 'block' | 'answer'>
type InputFor<Action extends WorkInput['action']> = Extract<WorkInput, { action: Action }>

const WORK_STEPS: Record<StepAction, (actor: TaskActor, root: TaskRoot) => Promise<unknown>> = {
  claim: async (actor, root) => {
    ensure(root.task.state === 'ready', 'stale_epoch')
    await claimTask(actor, root)
  },
  renew: renewTask,
  release: releaseTask,
  unblock: unblockTask,
}

const blockWithReason = async (actor: TaskActor, root: TaskRoot, input: InputFor<'block'>): Promise<ActionResult> => {
  const reason = input.text.trim()
  demand(reason !== '' && reason.length <= MAX_TASK_RESULT, 'Indica cosa serve per procedere.')
  const { notification } = await blockTask(actor, root, { reason, kind: 'needs_input', askOwner: input.askOwner })
  const warned = notification?.resolved === false
  return { ok: true, ...(warned && { warning: 'Task bloccato. Avviso non confermato, controlla la conversazione.' }) }
}

const ANSWERED: Record<Awaited<ReturnType<typeof unblockTask>>['outcome'], ActionResult> = {
  unblocked: { ok: true },
  changed: { ok: true, warning: 'Risposta inviata. Il task è cambiato, verifica lo stato prima di sbloccarlo.' },
  unconfirmed: { ok: true, warning: 'Risposta inviata. Verifica lo stato del task e, se necessario, sbloccalo.' },
}

const answerQuestion = async (actor: TaskActor, root: TaskRoot, input: InputFor<'answer'>): Promise<ActionResult> => {
  ensure(root.task.blocked?.reason === input.question, 'answer_stale')
  const text = input.text.trim()
  demand(text !== '' && text.length <= MAX_TASK_RESULT && CLIENT_ID_PATTERN.test(input.clientId), 'Controlla la risposta.')
  const { outcome } = await unblockTask(actor, root, {
    answer: { id: idempotentMessageId(actor.person.userId, input.clientId), text },
  })
  return ANSWERED[outcome]
}

const completeWithResult = async (actor: TaskActor, root: TaskRoot, input: InputFor<'complete'>): Promise<ActionResult> => {
  const result = input.text.trim() || `Fatto da @${actor.person.handle}.`
  demand(result.length <= MAX_TASK_RESULT, 'Accorcia il risultato.')
  return await done(completeNow(actor, root, result))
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
  return await done(WORK_STEPS[input.action](actor, root))
}

export const workOnTask = async (root: TaskRoot, member: TaskPerson, input: WorkInput): Promise<ActionResult> =>
  await refusedAs(
    {
      task_assigned: STALE_TASK,
      task_claimed: STALE_TASK,
      task_waiting: STALE_TASK,
      task_blocked: STALE_TASK,
      task_finished: STALE_TASK,
    },
    async () => {
      ensure(input.epoch === root.task.epoch, 'stale_epoch')
      return await performWork(memberActor(member), root, input)
    }
  )
