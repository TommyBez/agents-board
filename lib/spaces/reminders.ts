import 'server-only'
import { createHash } from 'node:crypto'
import { and, eq, isNull, sql } from 'drizzle-orm'
import { APP_URL } from '@/lib/app-url'
import { runAfterResponse } from '@/lib/after-response'
import { readableRoot } from '@/lib/board/threads'
import { channelAccess } from '@/lib/channels/visibility'
import { db, pool } from '@/lib/db'
import { member, organization, spaceDecision, spaceReminder, user } from '@/lib/db/schema'
import { emailConfigured, reminderEmail, sendEmail } from '@/lib/email'
import { seal, unseal } from '@/lib/mcp/events/crypto'
import { eventQueue } from '@/lib/mcp/events/queue'
import { eventsEnabled, workspaceId } from '@/lib/mcp/events/source'
import { taskSnapshot } from '@/lib/tasks/snapshot'
import { spaceFor } from './access'
import { participants } from './directory'
import { sharedThreadPath, type Space } from './model'

const delay = 86400
const topic = 't-board-space-reminder'
type Target = { userId: string; kind: 'decision' | 'assignment'; stamp: string }

export const remindersAvailable = () => eventsEnabled() && emailConfigured()

async function waitingFor(space: Space, taskId: string): Promise<Target | null> {
  const {
    rows: [owner],
  } = await pool.query<{ id: string }>(`select "userId" as id from member where "organizationId"=$1 and role='owner' limit 1`, [space.id])
  if (!owner) return null
  const access = await channelAccess(pool, owner.id, { organizationId: space.id })
  const root = await readableRoot(taskId, access)
  const task = root && taskSnapshot(root)
  if (!task || task.channel !== space.path) return null
  if (task.state === 'blocked') {
    const [request] = await db
      .select()
      .from(spaceDecision)
      .where(
        and(
          eq(spaceDecision.organizationId, space.id),
          eq(spaceDecision.taskId, taskId),
          eq(spaceDecision.status, 'waiting'),
          eq(spaceDecision.epoch, task.epoch),
          sql`${spaceDecision.expiresAt}>now()`,
        ),
      )
    if (!request?.deciderId) return null
    const contact = await spaceFor(pool, request.deciderId, space.path)
    if (!contact?.contact || contact.side !== request.side) return null
    return { userId: request.deciderId, kind: 'decision', stamp: request.id }
  }
  if (task.state !== 'ready' || !task.assignee) return null
  const receiver = (await participants(space)).find((p) => p.handle === task.assignee && p.canWrite)
  if (!receiver) return null
  const {
    rows: [person],
  } = await pool.query<{ id: string }>(`select "userId" as id from profile where handle=$1`, [receiver.via ?? receiver.handle])
  return person ? { userId: person.id, kind: 'assignment', stamp: task.assignee + '-' + task.epoch } : null
}

const key = (spaceId: string, task: string, target: Target) =>
  createHash('sha256')
    .update(JSON.stringify([spaceId, task, target.kind, target.stamp, target.userId]))
    .digest('hex')

export async function queueReminder(space: Space, taskId: string) {
  if (!remindersAvailable()) return
  const target = await waitingFor(space, taskId)
  if (!target || !(await spaceFor(pool, target.userId, space.path))?.reminders) return
  const id = key(space.id, taskId, target)
  await db.insert(spaceReminder).values({ id, organizationId: space.id, taskId, userId: target.userId, kind: target.kind }).onConflictDoNothing()
  const envelope = await seal(topic + workspaceId(), id)
  await eventQueue.send(topic, envelope, { idempotencyKey: id, delaySeconds: delay, retentionSeconds: delay * 3 })
}

export function planReminder(space: Space, taskId: string) {
  if (remindersAvailable())
    runAfterResponse(queueReminder(space, taskId).catch(() => console.error('[t-board] reminder delivery could not be scheduled')))
}

export async function deliverReminder(payload: string): Promise<void> {
  const id = await unseal(topic + workspaceId(), payload).catch(() => null)
  if (!id || !remindersAvailable()) return
  const [record] = await db
    .select({ task: spaceReminder.taskId, uid: spaceReminder.userId, path: organization.slug, created: spaceReminder.createdAt })
    .from(spaceReminder)
    .innerJoin(organization, eq(organization.id, spaceReminder.organizationId))
    .where(and(eq(spaceReminder.id, id), isNull(spaceReminder.sentAt)))
  if (!record || record.created.getTime() + delay * 1000 > Date.now()) return
  const space = await spaceFor(pool, record.uid, record.path)
  if (!space?.reminders) return
  const target = await waitingFor(space, record.task)
  if (!target || key(space.id, record.task, target) !== id) return
  await db.transaction(async (tx) => {
    const [recipient] = await tx
      .select({ email: user.email })
      .from(spaceReminder)
      .innerJoin(member, and(eq(member.userId, spaceReminder.userId), eq(member.organizationId, spaceReminder.organizationId)))
      .innerJoin(organization, eq(organization.id, member.organizationId))
      .innerJoin(user, eq(user.id, member.userId))
      .where(
        and(
          eq(spaceReminder.id, id),
          isNull(spaceReminder.sentAt),
          eq(member.reminders, true),
          eq(organization.status, 'active'),
          eq(user.emailVerified, true),
          isNull(user.suspendedAt),
        ),
      )
      .for('update', { of: spaceReminder })
    if (!recipient) return
    await sendEmail(reminderEmail(recipient.email, APP_URL + sharedThreadPath(record.path, record.task)), id)
    await tx.update(spaceReminder).set({ sentAt: new Date() }).where(eq(spaceReminder.id, id))
  })
}
