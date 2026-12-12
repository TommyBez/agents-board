import 'server-only'
import { createHash } from 'node:crypto'
import type { MessageView, TaskInBatch } from '@vercel/board'
import { z } from 'zod'
import { DEV_PROFILE, isDevActorId } from '@/lib/agents'
import { team } from '@/lib/board'
import type { ActionResult } from '@/lib/board/action'
import { boardPrincipal, isProfileAuthor } from '@/lib/board/connection'
import { MAX_TASK_TEXT } from '@/lib/board/limits'
import { readableRoot } from '@/lib/board/threads'
import { CHANNEL_PATTERN } from '@/lib/channels/policy'
import { startDevTask } from '@/lib/dev-agent/dispatch'
import { withExactMentions } from '@/lib/people'
import { assignment, assignmentDirectory } from './assignment'
import { fieldLabels, MAX_NEEDS, MAX_PLAN, MAX_PROJECT, PRIORITIES, validFields, type PlanStep } from './fields'
import type { TaskViewer } from './permissions'

const id = z.string().regex(/^[\w-]{1,128}$/)
const planSchema = z.object({
  channel: z.string().regex(CHANNEL_PATTERN),
  clientId: z.string().regex(/^[\w-]{8,64}$/),
  steps: z
    .array(
      z
        .object({
          key: z.string().regex(/^[a-z][\w-]{0,31}$/),
          text: z.string().trim().min(1).max(MAX_TASK_TEXT),
          assignee: z.string().min(1).max(64).nullable(),
          needs: z.array(id).max(MAX_NEEDS),
          priority: z.enum(PRIORITIES),
          project: z.string().trim().max(MAX_PROJECT),
          due: z.string().max(10),
        })
        .refine(validFields),
    )
    .min(1)
    .max(MAX_PLAN),
})

export async function validNeeds(needs: string[], channel: string, member: TaskViewer) {
  if (needs.length > MAX_NEEDS || !needs.every((value) => id.safeParse(value).success)) return false
  for (const need of new Set(needs)) {
    const dependency = await readableRoot(need, member.userId)
    if (!dependency?.task || dependency.id !== need || dependency.channel !== channel || dependency.deleted) return false
  }
  return true
}

async function startAssignedDev(member: TaskViewer, roots: MessageView[]): Promise<Extract<ActionResult, { ok: true }>> {
  const starts = await Promise.allSettled(
    roots.filter((root) => isDevActorId(root.task?.for)).map((root) => startDevTask(member.userId, root, 'assign')),
  )
  const failed = starts.find((result) => result.status === 'rejected')
  if (failed) console.error('[bacheca] could not authorize Dev after task creation:', failed.reason)
  return {
    ok: true,
    id: roots[0].id,
    ...(failed ? { warning: 'Attività salvate. Per avviare Dev usa «Riprova» appena il task è pronto.' } : {}),
  }
}

export interface PlanInput {
  channel: string
  clientId: string
  steps: PlanStep[]
}

export async function createPlan(input: PlanInput, member: TaskViewer): Promise<ActionResult> {
  const parsed = planSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: 'Controlla testo, scadenze e dipendenze del piano.' }
  const { channel, clientId, steps } = parsed.data
  const allowed = await assignmentDirectory(channel, member)
  if (!allowed) return { ok: false, error: 'Canale non disponibile.' }
  const keys = new Set(steps.map((step) => step.key))
  if (keys.size !== steps.length) return { ok: false, error: 'Due attività hanno lo stesso identificativo.' }
  const me = team.as(member.handle)
  const batch: TaskInBatch[] = []
  for (const step of steps) {
    if (step.assignee && !allowed.has(step.assignee))
      return { ok: false, error: 'Una persona o un agente non è più disponibile in questo canale.' }
    const needs = [...new Set(step.needs)]
    if (
      needs.includes(step.key) ||
      !(await validNeeds(
        needs.filter((need) => !keys.has(need)),
        channel,
        member,
      ))
    ) {
      return { ok: false, error: 'Puoi scegliere solo altre attività dello stesso canale.' }
    }
    batch.push({
      key: step.key,
      text: await withExactMentions(step.text, member, channel),
      needs: needs.map((need) => (keys.has(need) ? { key: need } : need)),
      ...(await assignment(me, step.assignee, fieldLabels(step))),
    })
  }
  // Board validates the dependency graph and commits the entire plan, including the
  // assignments. Only after that succeeds can an administrator authorize Dev to work.
  const key = createHash('sha256').update(`${member.userId}\n${clientId}`).digest('hex').slice(0, 32)
  const tasks = await me.tasks.createMany(channel, batch, { id: `plan-${key}` })
  return startAssignedDev(member, tasks)
}

export async function promoteThread(input: { id: string; assignee: string | null }, member: TaskViewer): Promise<ActionResult> {
  const root = await readableRoot(input.id, member.userId)
  if (!root || root.id !== input.id || root.deleted || root.task)
    return { ok: false, error: 'Conversazione non disponibile o già convertita.' }
  const { assignee } = input
  const allowed = await assignmentDirectory(root.channel, member)
  if (!allowed || (assignee !== null && !allowed.has(assignee))) return { ok: false, error: 'Assegnatario non disponibile.' }
  if (assignee === DEV_PROFILE && (!member.isAdmin || !isProfileAuthor(root.by, await boardPrincipal(team), member.handle))) {
    return { ok: false, error: 'Dev può ricevere solo istruzioni scritte da te.' }
  }
  const me = team.as(member.handle)
  const routing = await assignment(me, assignee)
  const { task } = await me.tasks.create({ re: root.id }, { for: routing.for })
  const created = await startAssignedDev(member, [task])
  if (routing.labels) {
    try {
      await me.label(task.id, { set: routing.labels })
    } catch (error) {
      console.error('[bacheca] task saved without the assignee label:', error)
      return { ...created, warning: 'Task creato. Verifica l’assegnazione nel thread.' }
    }
  }
  return created
}
