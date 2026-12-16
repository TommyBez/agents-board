import 'server-only'
import { createHash, randomUUID } from 'node:crypto'
import { and, desc, eq, gt, inArray, sql } from 'drizzle-orm'
import { team } from '@/lib/board'
import { actorHandle, boardPrincipal, isLocalPrincipal } from '@/lib/board/connection'
import { scopedBoard } from '@/lib/board/scope'
import { readableRoot } from '@/lib/board/threads'
import { db, pool } from '@/lib/db'
import { profile, spaceDecision as decision } from '@/lib/db/schema'
import { assertTaskAccess, blockTask, taskRootOf, type TaskActor } from '@/lib/tasks/commands'
import { actsInPerson, holdsClaim, taskAssignee, type TaskRoot } from '@/lib/tasks/policy'
import type { HumanActor } from './actor'
import { planReminder } from './reminders'
import { publicSide, SpaceError, type Side } from './model'

export type Decision = typeof decision.$inferSelect
export type Choice = NonNullable<Decision['choice']>
const stale = 'La decisione è cambiata o è scaduta. Rileggi l’incarico e verifica la versione corrente.'
const wrongPerson = 'Può rispondere solo il referente indicato, con il proprio account.'
const lifetime = 7 * 86400_000
const kind = 'awaiting_approval'

function fingerprint(root: TaskRoot) {
  return createHash('sha256')
    .update(
      JSON.stringify([
        root.id,
        root.channel,
        root.revision,
        root.text,
        root.attachments.map((f) => f.id),
        root.task.by,
        taskAssignee(root),
        root.task.needs,
        root.labels.risultato,
        root.labels.project,
        root.labels.due,
      ]),
    )
    .digest('hex')
}

const pending = (row: Decision) => ['preparing', 'waiting', 'answered'].includes(row.status)
const matches = (row: Decision, root: TaskRoot) =>
  root.task.state === 'blocked' && root.task.blocked?.kind === kind && row.epoch === root.task.epoch && row.fingerprint === fingerprint(root)
const topic = (spaceId: string, task: string) => and(eq(decision.organizationId, spaceId), eq(decision.taskId, task))

export async function decisionHistory(spaceId: string, taskId: string) {
  const rows = await db
    .select({ record: decision, handle: profile.handle })
    .from(decision)
    .leftJoin(profile, eq(profile.userId, decision.deciderId))
    .where(topic(spaceId, taskId))
    .orderBy(desc(decision.version))
  return rows.map(({ record, handle }) => ({ ...record, handle }))
}

export async function publicDecision(spaceId: string, taskId: string) {
  const [row] = await decisionHistory(spaceId, taskId)
  if (!row) return null
  const expired = row.status === 'waiting' && row.expiresAt <= new Date()
  const instruction =
    row.status === 'resumed'
      ? 'Read the current task and its limits before claiming it again.'
      : row.status === 'answered'
        ? 'The decision is saved. Wait for delivery before doing more work.'
        : row.status === 'preparing'
          ? 'The requester must retry the same block_task to confirm the hold.'
          : row.status === 'revision' || expired || row.status === 'superseded'
            ? 'Check the current task. If still blocked, the assignee must submit a new block_task with replaces set to this version.'
            : !row.handle
              ? 'Ask the space manager to appoint a human contact, then renew the question.'
              : 'Wait for the designated person to respond in T-Board.'
  return {
    version: row.version,
    question: row.question,
    consequence: row.consequence,
    requestedBy: row.requestedBy,
    side: publicSide(row.side),
    decider: row.handle,
    status: row.status,
    expiresAt: row.expiresAt.toISOString(),
    choice: row.choice,
    answer: row.answer,
    decidedAt: row.decidedAt?.toISOString() ?? null,
    requiresHuman: row.status === 'waiting' && !expired,
    expired,
    instruction,
  }
}

const validContact = sql`exists(select 1 from member m join organization o on o.id=m."organizationId"
  join "user" u on u.id=m."userId" and u."suspendedAt" is null
  where o.status='active' and o.id=${decision.organizationId} and m."userId"=${decision.deciderId}
    and m.side=${decision.side} and (m.role='owner' or o."clientLeadId"=m."userId"))`

async function contact(spaceId: string, side: Side) {
  const { rows } = await pool.query<{ id: string }>(
    `select m."userId" as id from member m join organization o on o.id=m."organizationId"
    join "user" u on u.id=m."userId" and u."suspendedAt" is null join profile p on p."userId"=u.id
    where o.id=$1 and o.status='active' and m.side=$2 and (m.role='owner' or m."userId"=o."clientLeadId") order by m."createdAt" limit 1`,
    [spaceId, side],
  )
  return rows[0]?.id ?? null
}

async function current(actor: TaskActor, id: string) {
  const access = await actor.live?.()
  const root = access && (await readableRoot(id, access))
  if (!root || !actor.space || root.channel !== actor.space.path || !root.task) throw new SpaceError(stale)
  return taskRootOf(root)
}

export async function requestDecision(
  actor: TaskActor,
  root: TaskRoot,
  input: {
    epoch: number
    question: string
    consequence: string
    side: Side
    replaces?: number
  },
) {
  const space = actor.space
  const question = input.question.trim()
  const consequence = input.consequence.trim()
  if (!space || !['client', 'studio'].includes(input.side) || !question || !consequence || question.length > 500 || consequence.length > 500) {
    throw new SpaceError('Indica la domanda e la conseguenza in un massimo di 500 caratteri ciascuna.')
  }
  await assertTaskAccess(actor, root.channel)
  await actor.writeText(root.channel, question)
  const deciderId = await contact(space.id, input.side)
  const prepared = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${space.id + ':' + root.id},0))`)
    const [last] = await tx.select().from(decision).where(topic(space.id, root.id)).orderBy(desc(decision.version)).limit(1).for('update')
    const same =
      last && last.requestedBy === actor.profile && last.question === question && last.consequence === consequence && last.side === input.side
    if (
      last &&
      pending(last) &&
      same &&
      last.deciderId === deciderId &&
      last.expiresAt > new Date() &&
      ((last.status === 'preparing' &&
        last.fingerprint === fingerprint(root) &&
        (last.epoch === root.task.epoch || root.task.blocked?.kind === kind)) ||
        matches(last, root))
    )
      return last
    if (root.task.epoch !== input.epoch || taskAssignee(root) !== actor.profile) throw new SpaceError(stale)
    if (root.task.state === 'blocked') {
      if (
        !last ||
        last.requestedBy !== actor.profile ||
        last.status === 'answered' ||
        last.status === 'resumed' ||
        input.replaces !== last.version ||
        root.task.blocked?.kind !== kind
      )
        throw new SpaceError(stale)
    } else if (!holdsClaim(actor, root)) throw new SpaceError('Prima prendi in carico la richiesta.')
    if (last && pending(last)) await tx.update(decision).set({ status: 'superseded' }).where(eq(decision.id, last.id))
    const [created] = await tx
      .insert(decision)
      .values({
        id: randomUUID(),
        organizationId: space.id,
        taskId: root.id,
        version: (last?.version ?? 0) + 1,
        epoch: root.task.epoch,
        fingerprint: fingerprint(root),
        side: input.side,
        requestedBy: actor.profile,
        deciderId,
        question,
        consequence,
        status: 'preparing',
        expiresAt: new Date(Date.now() + lifetime),
      })
      .returning()
    return created
  })
  if (prepared.status === 'preparing') {
    let latest = await current(actor, root.id)
    if (latest.task.state !== 'blocked') {
      if (latest.task.epoch !== prepared.epoch || !holdsClaim(actor, latest) || fingerprint(latest) !== prepared.fingerprint)
        throw new SpaceError(stale)
      const blocked = await blockTask(actor, latest, {
        reason: 'In attesa del referente.',
        epoch: prepared.epoch,
        kind,
      })
      latest = taskRootOf(blocked.task)
    }
    if (latest.task.blocked?.kind !== kind || taskAssignee(latest) !== actor.profile || prepared.fingerprint !== fingerprint(latest))
      throw new SpaceError(stale)
    await db
      .update(decision)
      .set({ status: 'waiting', epoch: latest.task.epoch, fingerprint: fingerprint(latest) })
      .where(and(eq(decision.id, prepared.id), eq(decision.status, 'preparing')))
  }
  const visible = await publicDecision(space.id, root.id)
  if (!visible || visible.version !== prepared.version) throw new SpaceError(stale)
  if (visible.status === 'waiting') {
    planReminder(space, root.id)
    if (visible.version > 1 || !visible.decider) {
      const note = visible.decider
        ? `@${visible.decider} nuova proposta da valutare · v${visible.version}.`
        : `Decisione v${visible.version} sospesa. Manca il referente.`
      await assertTaskAccess(actor, root.channel)
      try {
        await actor.board.reply(root.id, { id: 'proposal-' + prepared.id, text: await actor.writeText(root.channel, note), noSync: true })
      } catch {
        return { ...visible, notificationConfirmed: false }
      }
    }
  }
  return visible
}

const choices = { accept: 'Confermo la proposta', limit: 'Procedi solo entro questi limiti', revise: 'Chiedo modifiche' }

export async function answerDecision(actor: HumanActor, id: string, version: number, choice: Choice, detail: string) {
  if (!actsInPerson(actor) || !Object.hasOwn(choices, choice)) throw new SpaceError(wrongPerson)
  const answer = detail.trim()
  if ((choice !== 'accept' && !answer) || answer.length > 500)
    throw new SpaceError('Indica i limiti o le modifiche richieste, entro 500 caratteri.')
  const [row] = await db
    .select()
    .from(decision)
    .where(and(eq(decision.id, id), eq(decision.organizationId, actor.space.id)))
  if (!row || row.deciderId !== actor.person.userId) throw new SpaceError(wrongPerson)
  await actor.writeText(actor.space.path, answer)
  if (row.version !== version || row.status !== 'waiting' || !matches(row, await current(actor, row.taskId))) throw new SpaceError(stale)
  const [saved] = await db
    .update(decision)
    .set({ status: 'answered', answer, choice, decidedAt: new Date() })
    .where(
      and(
        eq(decision.id, row.id),
        eq(decision.version, version),
        eq(decision.status, 'waiting'),
        eq(decision.deciderId, actor.person.userId),
        gt(decision.expiresAt, sql`now()`),
        validContact,
      ),
    )
    .returning()
  if (!saved) throw new SpaceError(stale)
  return deliverDecision(actor, id)
}

export async function deliverDecision(actor: HumanActor, id: string) {
  if (!actsInPerson(actor)) throw new SpaceError(wrongPerson)
  const [row] = await db
    .select()
    .from(decision)
    .where(
      and(
        eq(decision.id, id),
        eq(decision.organizationId, actor.space.id),
        eq(decision.deciderId, actor.person.userId),
        eq(decision.status, 'answered'),
        validContact,
      ),
    )
  if (!row?.choice) throw new SpaceError(stale)
  const finish = async (status: 'revision' | 'resumed' | 'superseded') => {
    await db
      .update(decision)
      .set({ status })
      .where(and(eq(decision.id, row.id), eq(decision.status, 'answered')))
    return status
  }
  try {
    const root = await current(actor, row.taskId)
    const key = 'decision-' + row.id
    if (!matches(row, root)) {
      if (row.replyId && !['blocked', 'canceled'].includes(root.task.state) && row.choice !== 'revise' && fingerprint(root) === row.fingerprint) {
        const receipt = await actor.board.thread(row.replyId, { limit: 1 })
        if (receipt?.message.id === row.taskId) return await finish('resumed')
      }
      return await finish('superseded')
    }
    const text = `Decisione v${row.version} · ${row.question}\n${choices[row.choice]}${row.answer ? ' — ' + row.answer : ''}`
    const reply = await actor.board.reply(row.taskId, { id: key, text: await actor.writeText(root.channel, text), noSync: true })
    const [saved] = await db
      .update(decision)
      .set({ replyId: reply.id })
      .where(and(eq(decision.id, row.id), eq(decision.status, 'answered'), validContact))
      .returning({ id: decision.id })
    if (!saved) throw new SpaceError(stale)
    if (row.choice === 'revise') return await finish('revision')
    const latest = await current(actor, row.taskId)
    if (!matches(row, latest)) return await finish('superseded')
    const [active] = await db
      .select({ id: decision.id })
      .from(decision)
      .where(and(eq(decision.id, id), eq(decision.status, 'answered'), validContact))
    if (!active) throw new SpaceError(stale)
    const board = isLocalPrincipal(await boardPrincipal(team))
      ? scopedBoard(await actor.live(), actorHandle(root.task.by), true, root.channel)
      : team
    await board.tasks.unblock(root.id)
    return await finish('resumed')
  } catch {
    return 'answered' as const
  }
}

export async function withdrawDecisions(spaceId: string, taskId: string) {
  await db
    .update(decision)
    .set({ status: 'superseded' })
    .where(and(topic(spaceId, taskId), inArray(decision.status, ['waiting', 'preparing', 'answered'])))
}
