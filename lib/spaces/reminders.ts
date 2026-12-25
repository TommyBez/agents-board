import 'server-only'
import { and, eq, isNull } from 'drizzle-orm'

import { runAfterResponse } from '@/lib/after-response'
import { APP_URL } from '@/lib/app-url'
import { readableRoot } from '@/lib/board/threads'
import { db } from '@/lib/db'
import type { Database } from '@/lib/db/database'
import { databaseFailure } from '@/lib/db/failure'
import { member, profile, spaceReminder } from '@/lib/db/schema'
import { digestOf } from '@/lib/digest'
import { emailConfigured, sendEmail } from '@/lib/email'
import { queue, queuesAvailable, seal, SPACE_REMINDER_TOPIC, unseal, workspaceId } from '@/lib/queue'
import { taskSnapshot } from '@/lib/tasks/snapshot'

import { openSpace } from './access'
import type { HumanActor } from './actor'
import { waitingDecision } from './decisions'
import { participants } from './directory'
import { reminderEmail } from './emails'
import { REMINDER_DELAY_HOURS } from './limits'
import { activeMembership } from './membership'
import type { Space } from './model'
import { sharedThreadPath } from './routes'

export const MAX_REMINDER_ATTEMPTS = 9
const delay = REMINDER_DELAY_HOURS * 60 * 60

const purpose = () => `space-reminder:${workspaceId()}`

export const remindersAvailable = () => queuesAvailable() && emailConfigured()

export const setReminders = async ({ person, shared }: HumanActor, reminders: boolean) => {
  await db
    .update(member)
    .set({ reminders })
    .where(and(eq(member.userId, person.userId), eq(member.organizationId, shared.space.id)))
}

const reminderFor = async (space: Pick<Space, 'id' | 'path'>, taskId: string) => {
  const reminder = (userId: string, kind: 'decision' | 'assignment', stamp: string) => ({
    id: digestOf([space.id, taskId, kind, stamp, userId]),
    userId,
  })
  const root = await readableRoot(taskId, { canRead: (path) => path === space.path })
  const task = root && taskSnapshot(root)
  if (task?.state === 'blocked') {
    const request = await waitingDecision(space.id, taskId, task.epoch)
    return request ? reminder(request.userId, 'decision', request.id) : null
  }
  if (task?.state !== 'ready' || task.assignee === null) {
    return null
  }
  const people = await participants(space)
  const receiver = people.find((p) => p.handle === task.assignee && p.canWrite)
  if (!receiver) {
    return null
  }
  const [person] = await db
    .select({ id: profile.userId })
    .from(profile)
    .where(eq(profile.handle, receiver.via ?? receiver.handle))
  return reminder(person.id, 'assignment', `${task.assignee}-${task.epoch}`)
}

export const queueReminder = async (space: Space, taskId: string) => {
  const reminder = remindersAvailable() ? await reminderFor(space, taskId) : null
  const recipient = reminder && (await openSpace(db, reminder.userId, space.path))
  if (!reminder || recipient?.reminders !== true) {
    return
  }
  const { id, userId } = reminder
  await db.insert(spaceReminder).values({ id, organizationId: space.id, taskId, userId }).onConflictDoNothing()
  const envelope = await seal(purpose(), id)
  await queue.send(SPACE_REMINDER_TOPIC, envelope, { idempotencyKey: id, delaySeconds: delay, retentionSeconds: delay * 3 })
}

const attemptReminder = async (space: Space, taskId: string) => {
  try {
    await queueReminder(space, taskId)
  } catch (error) {
    console.error('[t-board] reminder delivery could not be scheduled:', databaseFailure(error))
  }
}

export const planReminder = (space: Space, taskId: string) => {
  runAfterResponse(attemptReminder(space, taskId))
}

const unsent = (reader: Database, id: string) =>
  reader
    .select({
      created: spaceReminder.createdAt,
      task: spaceReminder.taskId,
      email: activeMembership.email,
      space: { id: activeMembership.id, path: activeMembership.path },
    })
    .from(spaceReminder)
    .innerJoin(
      activeMembership,
      and(eq(activeMembership.id, spaceReminder.organizationId), eq(activeMembership.userId, spaceReminder.userId))
    )
    .where(and(eq(spaceReminder.id, id), isNull(spaceReminder.sentAt), eq(activeMembership.status, 'active'), activeMembership.reminders))

export const deliverReminder = async (payload: string): Promise<void> => {
  const id = await unseal(purpose(), payload).catch(() => null)
  if (id === null || !remindersAvailable()) {
    return
  }
  const [due] = await unsent(db, id)
  if (due === undefined || due.created.getTime() + delay * 1000 > Date.now()) {
    return
  }
  const reminder = await reminderFor(due.space, due.task)
  if (reminder?.id !== id) {
    return
  }
  await db.transaction(async (tx) => {
    const [standing] = await unsent(tx, id).for('update', { of: spaceReminder })
    if (standing === undefined) {
      return
    }
    await sendEmail(reminderEmail(standing.email, APP_URL + sharedThreadPath(standing.space.path, standing.task)), id)
    await tx.update(spaceReminder).set({ sentAt: new Date() }).where(eq(spaceReminder.id, id))
  })
}
