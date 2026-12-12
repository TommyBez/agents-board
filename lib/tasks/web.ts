import 'server-only'
import { z } from 'zod'
import { team } from '@/lib/board'
import { MAX_TASK_RESULT, MAX_TASK_TEXT } from '@/lib/board/limits'
import { readableRoot } from '@/lib/board/threads'
import { channelAccess } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import { listExternalAgentIdentities } from '@/lib/external-agents'
import { channelSchema, CLIENT_ID_PATTERN, clientIdSchema, idempotentMessageId, messageIdSchema } from '@/lib/inputs'
import { STALE_TASK, TASK_REFUSALS } from '@/lib/action-errors'
import type { ActionResult } from '@/lib/member-action'
import { withExactMentions } from '@/lib/people'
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
  type TaskActor,
} from './commands'
import { createPlan, planBatch, promoteThread } from './creation'
import { fieldLabels, MAX_PROJECT, PRIORITIES, validFields, type TaskFields } from './labels'
import { MAX_ATOMIC_PLAN, MAX_LEASE_SECONDS, MAX_NEEDS, PLAN_KEY_PATTERN } from './limits'
import { TaskRefusal, type TaskRefusalCode } from './outcomes'
import type { TaskPerson, TaskRoot } from './policy'

// The web app's task writes: a person acts in person, and every refusal gets its Italian wording.
// The server actions in ./actions.ts take the member from the session, never from the request.

export function memberActor(member: TaskPerson): TaskActor {
  let identities: ReturnType<typeof listExternalAgentIdentities> | undefined
  return {
    profile: member.handle,
    person: member,
    board: team.as(member.handle),
    identities: () => (identities ??= listExternalAgentIdentities()),
    writeText: (channel, text) => withExactMentions(text, member, channel),
  }
}

type Wording = Partial<Record<TaskRefusalCode, string>>

/** A refusal as this action words it. Others reach asMember, which words them as every action does. */
async function worded(wording: Wording, run: () => Promise<ActionResult>): Promise<ActionResult> {
  try {
    return await run()
  } catch (error) {
    const override = error instanceof TaskRefusal ? wording[error.code] : undefined
    if (!override) throw error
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
          assignee: z.string().min(1).max(64).nullable(),
          needs: z.array(messageIdSchema).max(MAX_NEEDS),
          priority: z.enum(PRIORITIES),
          project: z.string().trim().max(MAX_PROJECT),
          due: z.string().max(10),
        })
        .refine(validFields),
    )
    .min(1)
    .max(MAX_ATOMIC_PLAN),
})

export interface PlanStep extends TaskFields {
  key: string
  text: string
  assignee: string | null
  needs: string[]
}

export interface PlanInput {
  channel: string
  clientId: string
  steps: PlanStep[]
}

const DEV_NOT_STARTED = 'Attività salvate. Per avviare Dev usa «Riprova» appena il task è pronto.'

export async function planTasks(input: PlanInput, member: TaskPerson): Promise<ActionResult> {
  const parsed = planSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'Controlla testo, scadenze e dipendenze del piano.' }
  const { channel, clientId, steps } = parsed.data
  const actor = memberActor(member)
  return worded(
    {
      invalid_assignee: 'Una persona o un agente non è più disponibile in questo canale.',
      invalid_needs: 'Puoi scegliere solo altre attività dello stesso canale.',
      not_found: 'Puoi scegliere solo altre attività dello stesso canale.',
      not_a_task: 'Puoi scegliere solo altre attività dello stesso canale.',
      need_is_reply: 'Puoi scegliere solo altre attività dello stesso canale.',
      need_in_other_channel: 'Puoi scegliere solo altre attività dello stesso canale.',
    },
    async () => {
      const batch = await planBatch(actor, channel, steps.map((step) => ({ ...step, labels: fieldLabels(step) })))
      const { tasks, devStarted } = await createPlan(actor, channel, batch, `plan-${idempotentMessageId(member.userId, clientId)}`)
      return { ok: true, id: tasks[0].id, ...(!devStarted && { warning: DEV_NOT_STARTED }) }
    },
  )
}

const UNAVAILABLE = 'Conversazione non disponibile o già convertita.'

export async function convertToTask(input: { id: string; assignee: string | null }, member: TaskPerson): Promise<ActionResult> {
  const original = await readableRoot(input.id, await channelAccess(pool, member.userId))
  if (!original) return { ok: false, error: UNAVAILABLE }
  return worded(
    {
      not_a_root: UNAVAILABLE,
      already_a_task: UNAVAILABLE,
      invalid_assignee: 'Assegnatario non disponibile.',
      dev_needs_admin: 'Dev può ricevere solo istruzioni scritte da te.',
    },
    async () => {
      const created = await promoteThread(memberActor(member), original, input.id, { needs: [], assignee: input.assignee })
      const warning = !created.labeled ? 'Task creato. Verifica l’assegnazione nel thread.' : !created.devStarted ? DEV_NOT_STARTED : undefined
      return { ok: true, id: created.task.id, ...(warning && { warning }) }
    },
  )
}

export async function assign(root: TaskRoot, input: { assignee: string | null; expected: string | null }, member: TaskPerson): Promise<ActionResult> {
  const { mirrored } = await assignTask(memberActor(member), root, input.assignee, input.expected)
  return mirrored ? { ok: true } : { ok: true, warning: 'Assegnazione salvata. Controlla il responsabile aggiornato.' }
}

export async function updateFields(root: TaskRoot, input: { fields: TaskFields; expected: Record<string, string> }, member: TaskPerson): Promise<ActionResult> {
  if (!validFields(input.fields)) return { ok: false, error: 'Controlla priorità, progetto e scadenza.' }
  await setFields(memberActor(member), root, input.fields, input.expected)
  return { ok: true }
}

export async function updateNeeds(root: TaskRoot, needs: string[], member: TaskPerson): Promise<ActionResult> {
  const refused = 'Non puoi modificare le dipendenze di questo task.'
  const wording = { task_not_owned: refused, task_claimed: refused, task_finished: refused, not_found: TASK_REFUSALS.invalid_needs, not_a_task: TASK_REFUSALS.invalid_needs }
  return worded(wording, async () => {
    await setNeeds(memberActor(member), root, needs)
    return { ok: true }
  })
}

export async function cancel(root: TaskRoot, member: TaskPerson): Promise<ActionResult> {
  return worded({ task_not_owned: 'Solo chi ha creato il task può annullarlo.' }, async () => {
    await cancelTask(memberActor(member), root, `Annullato da @${member.handle}.`)
    return { ok: true }
  })
}

export async function retry(root: TaskRoot, member: TaskPerson): Promise<ActionResult> {
  await retryTask(memberActor(member), root)
  return { ok: true }
}

export type WorkInput = { id: string; epoch: number } & (
  | { action: 'claim' | 'release' | 'renew' | 'unblock' }
  | { action: 'complete'; text: string }
  | { action: 'block'; text: string; askOwner?: boolean }
  | { action: 'answer'; text: string; question: string; clientId: string }
)

// Work on a task someone else moved meanwhile: every such refusal reads as a stale task.
const WORK_WORDING: Wording = Object.fromEntries(
  (['task_assigned', 'task_claimed', 'task_waiting', 'task_blocked', 'task_finished'] satisfies TaskRefusalCode[]).map((code) => [code, STALE_TASK]),
)

export async function workOnTask(root: TaskRoot, member: TaskPerson, input: WorkInput): Promise<ActionResult> {
  if (input.epoch !== root.task.epoch) return { ok: false, error: STALE_TASK }
  const actor = memberActor(member)
  const { epoch } = input
  return worded(WORK_WORDING, async () => {
    switch (input.action) {
      case 'claim':
        if (root.task.state !== 'ready') return { ok: false, error: STALE_TASK }
        await claimTask(actor, root, MAX_LEASE_SECONDS)
        break
      case 'renew':
        await renewTask(actor, root, MAX_LEASE_SECONDS, epoch)
        break
      case 'release':
        await releaseTask(actor, root, epoch)
        break
      case 'block': {
        const reason = input.text.trim()
        if (!reason || reason.length > MAX_TASK_RESULT) return { ok: false, error: 'Indica cosa serve per procedere.' }
        const { notification } = await blockTask(actor, root, { reason, kind: 'needs_input', askOwner: input.askOwner, epoch })
        if (notification && !notification.resolved) {
          return { ok: true, warning: 'Task bloccato. Avviso non confermato, controlla la conversazione.' }
        }
        break
      }
      case 'answer': {
        if (root.task.blocked?.reason !== input.question) return { ok: false, error: STALE_TASK }
        const text = input.text.trim()
        if (!text || text.length > MAX_TASK_RESULT || !CLIENT_ID_PATTERN.test(input.clientId)) {
          return { ok: false, error: 'Controlla la risposta.' }
        }
        const answer = { id: idempotentMessageId(member.userId, input.clientId), text }
        const { outcome } = await unblockTask(actor, root, { epoch, answer })
        if (outcome === 'changed') return { ok: true, warning: 'Risposta inviata. Il task è cambiato, verifica lo stato prima di sbloccarlo.' }
        if (outcome === 'unconfirmed') return { ok: true, warning: 'Risposta inviata. Verifica lo stato del task e, se necessario, sbloccalo.' }
        break
      }
      case 'unblock':
        if (root.task.state !== 'blocked') return { ok: false, error: STALE_TASK }
        await unblockTask(actor, root, { epoch })
        break
      case 'complete': {
        const result = input.text.trim() || `Fatto da @${member.handle}.`
        if (result.length > MAX_TASK_RESULT) return { ok: false, error: 'Accorcia il risultato.' }
        await completeNow(actor, root, result, epoch)
        break
      }
    }
    return { ok: true }
  })
}
