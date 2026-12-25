import 'server-only'
import { z } from 'zod'

import { MAX_HANDLE_INPUT } from '@/lib/accounts/handles'
import type { ActionResult } from '@/lib/action-result'
import { team } from '@/lib/board'
import { MAX_TASK_RESULT, MAX_TASK_TEXT } from '@/lib/board/limits'
import { readableRoot } from '@/lib/board/threads'
import { channelAccess, INTERNAL_SCOPE } from '@/lib/channels/visibility'
import { db } from '@/lib/db'
import { channelSchema, CLIENT_ID_PATTERN, clientIdSchema, idempotentMessageId, messageIdSchema } from '@/lib/inputs'
import { internalAgents, withExactMentions } from '@/lib/people'
import { ensure, RefusalError, REFUSALS, STALE_TASK } from '@/lib/refusals'
import type { RefusalCode } from '@/lib/refusals'
import { demand } from '@/lib/user-error'

import { blockTask, claimTask, completeNow, releaseTask, renewTask, unblockTask } from './commands'
import type { TaskActor } from './commands'
import { createPlan, planBatch, promoteThread } from './creation'
import { internalActor } from './internal'
import { fieldLabels, MAX_PROJECT, PRIORITIES, validFields } from './labels'
import { MAX_ATOMIC_PLAN, MAX_NEEDS, PLAN_KEY_PATTERN } from './limits'
import type { TaskPerson, TaskRoot } from './policy'
import { RETRY_WITH_DEV } from './state'

export const memberActor = (member: TaskPerson): TaskActor => {
  let identities: ReturnType<typeof internalAgents> | undefined
  return internalActor({
    profile: member.handle,
    person: member,
    board: team.as(member.handle),
    identities: async () => await (identities ??= internalAgents()),
    writeText: async (channel, text) => await withExactMentions(text, member, channel),
  })
}

export type Wording = Partial<Record<RefusalCode, string>>

export const worded = (text: string, ...codes: RefusalCode[]): Wording => Object.fromEntries(codes.map((code) => [code, text]))

export const refusedAs = async (wording: Wording, change: () => Promise<ActionResult>): Promise<ActionResult> => {
  try {
    return await change()
  } catch (error) {
    if (error instanceof RefusalError) {
      return { ok: false, error: wording[error.code] ?? REFUSALS[error.code] }
    }
    throw error
  }
}

export const done = async (change: Promise<unknown>): Promise<ActionResult> => {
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
      ...worded(
        'Puoi scegliere solo altre attività dello stesso canale.',
        'invalid_needs',
        'not_found',
        'not_a_task',
        'need_is_reply',
        'need_in_other_channel'
      ),
    },
    async () => {
      const batch = await planBatch(
        actor,
        channel,
        steps.map((step) => ({ ...step, labels: fieldLabels(step) }))
      )
      const { tasks, devStarted } = await createPlan(actor, channel, batch, `plan-${idempotentMessageId(member.userId, clientId)}`)
      return { ok: true, id: tasks[0].id, warning: devStarted ? undefined : DEV_NOT_STARTED }
    }
  )
}

const UNAVAILABLE = 'Conversazione non disponibile o già convertita.'

export const convertToTask = async (input: { id: string; assignee: string | null }, member: TaskPerson): Promise<ActionResult> => {
  const original = await readableRoot(input.id, await channelAccess(db, member.userId, INTERNAL_SCOPE))
  demand(original, UNAVAILABLE)
  return await refusedAs(
    {
      ...worded(UNAVAILABLE, 'not_a_root', 'already_a_task'),
      invalid_assignee: 'Assegnatario non disponibile.',
      dev_needs_admin: 'Dev può ricevere solo istruzioni scritte da te.',
    },
    async () => {
      const created = await promoteThread(memberActor(member), original, input.id, { needs: [], assignee: input.assignee })
      const startWarning = created.devStarted ? undefined : DEV_NOT_STARTED
      const warning = created.labeled ? startWarning : 'Task creato. Verifica l’assegnazione nel thread.'
      return { ok: true, id: created.task.id, warning }
    }
  )
}

export type WorkInput = { id: string; epoch: number } & (
  | { action: 'claim' | 'release' | 'renew' | 'unblock' }
  | { action: 'complete'; text: string }
  | { action: 'block'; text: string; askOwner?: boolean }
  | { action: 'answer'; text: string; question: string; clientId: string }
)

const WORK_STEPS = { claim: claimTask, renew: renewTask, release: releaseTask, unblock: unblockTask }

const ANSWERED = {
  unblocked: undefined,
  changed: 'Risposta inviata. Il task è cambiato, verifica lo stato prima di sbloccarlo.',
  unconfirmed: 'Risposta inviata. Verifica lo stato del task e, se necessario, sbloccalo.',
}

const performWork = async (actor: TaskActor, root: TaskRoot, input: WorkInput): Promise<ActionResult> => {
  if (input.action === 'block') {
    const reason = input.text.trim()
    demand(reason !== '' && reason.length <= MAX_TASK_RESULT, 'Indica cosa serve per procedere.')
    const { notification } = await blockTask(actor, root, { reason, kind: 'needs_input', askOwner: input.askOwner })
    const unconfirmed = notification?.resolved === false
    return { ok: true, warning: unconfirmed ? 'Task bloccato. Avviso non confermato, controlla la conversazione.' : undefined }
  }
  if (input.action === 'answer') {
    ensure(root.task.blocked?.reason === input.question, 'answer_stale')
    const text = input.text.trim()
    demand(text !== '' && text.length <= MAX_TASK_RESULT && CLIENT_ID_PATTERN.test(input.clientId), 'Controlla la risposta.')
    const id = idempotentMessageId(actor.person.userId, input.clientId)
    const { outcome } = await unblockTask(actor, root, { answer: { id, text } })
    return { ok: true, warning: ANSWERED[outcome] }
  }
  if (input.action === 'complete') {
    const result = input.text.trim() || `Fatto da @${actor.person.handle}.`
    demand(result.length <= MAX_TASK_RESULT, 'Accorcia il risultato.')
    return await done(completeNow(actor, root, result))
  }
  ensure(input.action !== 'claim' || root.task.state === 'ready', 'stale_epoch')
  return await done(WORK_STEPS[input.action](actor, root))
}

export const workOnTask = async (root: TaskRoot, member: TaskPerson, input: WorkInput): Promise<ActionResult> =>
  await refusedAs(worded(STALE_TASK, 'task_assigned', 'task_claimed', 'task_waiting', 'task_blocked', 'task_finished'), async () => {
    ensure(input.epoch === root.task.epoch, 'stale_epoch')
    return await performWork(memberActor(member), root, input)
  })
