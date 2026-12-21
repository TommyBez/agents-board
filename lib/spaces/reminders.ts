import 'server-only'
import { createHash } from 'node:crypto'

import { and, eq, isNull } from 'drizzle-orm'

import { runAfterResponse } from '@/lib/after-response'
import { APP_URL } from '@/lib/app-url'
import { readableRoot } from '@/lib/board/threads'
import { db } from '@/lib/db'
import { databaseFailure } from '@/lib/db/failure'
import { member, organization, profile, spaceReminder } from '@/lib/db/schema'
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
interface Target {
  userId: string
  kind: 'decision' | 'assignment'
  stamp: string
}

const purpose = () => `space-reminder:${workspaceId()}`

export const remindersAvailable = () => queuesAvailable() && emailConfigured()

export const setReminders = async ({ person, shared }: HumanActor, reminders: boolean) => {
  await db
    .update(member)
    .set({ reminders })
    .where(and(eq(member.userId, person.userId), eq(member.organizationId, shared.space.id)))
}

const waitingFor = async (space: Space, taskId: string): Promise<Target | null> => {
  const root = await readableRoot(taskId, { canRead: (path) => path === space.path })
  const task = root && taskSnapshot(root)
  if (!task) {
    return null
  }
  if (task.state === 'blocked') {
    const request = await waitingDecision(space.id, taskId, task.epoch)
    if (!request || request.deciderId === null) {
      return null
    }
    const contact = await openSpace(db, request.deciderId, space.path)
    if (contact?.contact !== true || contact.side !== request.side) {
      return null
    }
    return { userId: request.deciderId, kind: 'decision', stamp: request.id }
  }
  if (task.state !== 'ready' || task.assignee === null) {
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
  return person === undefined ? null : { userId: person.id, kind: 'assignment', stamp: `${task.assignee}-${task.epoch}` }
}

const key = (spaceId: string, task: string, target: Target) =>
  createHash('sha256')
    .update(JSON.stringify([spaceId, task, target.kind, target.stamp, target.userId]))
    .digest('hex')

export const queueReminder = async (space: Space, taskId: string) => {
  if (!remindersAvailable()) {
    return
  }
  const target = await waitingFor(space, taskId)
  if (!target) {
    return
  }
  const recipientSpace = await openSpace(db, target.userId, space.path)
  if (recipientSpace?.reminders !== true) {
    return
  }
  const id = key(space.id, taskId, target)
  await db.insert(spaceReminder).values({ id, organizationId: space.id, taskId, userId: target.userId }).onConflictDoNothing()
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
  if (remindersAvailable()) {
    runAfterResponse(attemptReminder(space, taskId))
  }
}

export const deliverReminder = async (payload: string): Promise<void> => {
  const id = await unseal(purpose(), payload).catch(() => null)
  if (id === null || !remindersAvailable()) {
    return
  }
  const records = await db
    .select({ task: spaceReminder.taskId, uid: spaceReminder.userId, path: organization.slug, created: spaceReminder.createdAt })
    .from(spaceReminder)
    .innerJoin(organization, eq(organization.id, spaceReminder.organizationId))
    .where(and(eq(spaceReminder.id, id), isNull(spaceReminder.sentAt)))
  const record = records.at(0)
  if (!record || record.created.getTime() + delay * 1000 > Date.now()) {
    return
  }
  const space = await openSpace(db, record.uid, record.path)
  if (space?.reminders !== true) {
    return
  }
  const target = await waitingFor(space, record.task)
  if (!target || key(space.id, record.task, target) !== id) {
    return
  }
  await db.transaction(async (tx) => {
    const recipients = await tx
      .select({ email: activeMembership.email })
      .from(activeMembership)
      .innerJoin(
        spaceReminder,
        and(eq(spaceReminder.organizationId, activeMembership.id), eq(spaceReminder.userId, activeMembership.userId))
      )
      .where(and(eq(spaceReminder.id, id), isNull(spaceReminder.sentAt), eq(activeMembership.status, 'active'), activeMembership.reminders))
      .for('update', { of: spaceReminder })
    const recipient = recipients.at(0)
    if (!recipient) {
      return
    }
    await sendEmail(reminderEmail(recipient.email, APP_URL + sharedThreadPath(record.path, record.task)), id)
    await tx.update(spaceReminder).set({ sentAt: new Date() }).where(eq(spaceReminder.id, id))
  })
}
