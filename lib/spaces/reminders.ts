import 'server-only'
import { createHash } from 'node:crypto'

import { and, eq, isNull } from 'drizzle-orm'

import { runAfterResponse } from '@/lib/after-response'
import { APP_URL } from '@/lib/app-url'
import { readableRoot } from '@/lib/board/threads'
import { threadPath } from '@/lib/channels/routes'
import { readableChannel } from '@/lib/channels/visibility'
import { db } from '@/lib/db'
import { databaseFailure } from '@/lib/db/failure'
import { member, organization, profile, spaceReminder } from '@/lib/db/schema'
import { emailConfigured, sendEmail } from '@/lib/email'
import { queue, queuesAvailable, seal, SPACE_REMINDER_TOPIC, unseal, workspaceId } from '@/lib/queue'
import { currentDecision } from '@/lib/tasks/decisions'
import { isStopped, isTaskRoot, taskAssignee } from '@/lib/tasks/permissions'
import type { TaskRoot } from '@/lib/tasks/permissions'
import { stopOf } from '@/lib/tasks/stops'

import { membership } from './access'
import type { HumanActor } from './actor'
import { participants } from './directory'
import { reminderEmail } from './emails'
import { REMINDER_DELAY_HOURS } from './limits'
import { activeMembership } from './membership'
import type { Space } from './model'

export const MAX_REMINDER_ATTEMPTS = 9
const delay = REMINDER_DELAY_HOURS * 60 * 60
type Place = Pick<Space, 'id' | 'path'>

interface Awaited {
  handle: string
  kind: 'decision' | 'question' | 'assignment'
  stamp: string
}

type Target = Omit<Awaited, 'handle'> & { userId: string; channel: string }

const purpose = () => `space-reminder:${workspaceId()}`

export const remindersAvailable = () => queuesAvailable() && emailConfigured()

export const setReminders = async ({ person, space }: HumanActor, reminders: boolean) => {
  await db
    .update(member)
    .set({ reminders })
    .where(and(eq(member.userId, person.userId), eq(member.organizationId, space.id)))
}

const awaitedOn = async (space: Place, root: TaskRoot): Promise<Awaited | null> => {
  const { state, epoch, blocked } = root.task
  const decision = isStopped(root) ? await currentDecision(db, space.id, root.id) : undefined
  const stop = stopOf(root, decision)
  if (stop?.kind === 'decision' && decision) {
    return { handle: decision.handle, kind: 'decision', stamp: decision.id }
  }
  if (stop?.kind === 'question' && stop.waitsFor !== null) {
    return { handle: stop.waitsFor, kind: 'question', stamp: `${epoch}-${blocked?.reason}` }
  }
  const assignee = taskAssignee(root)
  if (state !== 'ready' || assignee === null) {
    return null
  }
  const people = await participants(space)
  const receiver = people.find((person) => person.handle === assignee && person.canWrite)
  return receiver ? { handle: receiver.via ?? receiver.handle, kind: 'assignment', stamp: `${assignee}-${epoch}` } : null
}

const waitingFor = async (space: Place, taskId: string): Promise<Target | null> => {
  const root = await readableRoot(taskId, { canRead: () => true })
  if (!root || !isTaskRoot(root)) {
    return null
  }
  const awaited = await awaitedOn(space, root)
  if (!awaited) {
    return null
  }
  const { handle, kind, stamp } = awaited
  const [receiver] = await db.select({ userId: profile.userId }).from(profile).where(eq(profile.handle, handle))
  if (receiver === undefined) {
    return null
  }
  const { userId } = receiver
  const [place, channel] = await Promise.all([
    membership(db, userId, space.path),
    readableChannel(db, root.channel, userId, { organizationId: space.id }),
  ])
  return place?.reminders === true && channel ? { userId, kind, stamp, channel: channel.name } : null
}

const key = (spaceId: string, task: string, target: Target) =>
  createHash('sha256')
    .update(JSON.stringify([spaceId, task, target.kind, target.stamp, target.userId]))
    .digest('hex')

export const queueReminder = async (space: Place, taskId: string) => {
  if (!remindersAvailable()) {
    return
  }
  const target = await waitingFor(space, taskId)
  if (!target) {
    return
  }
  const id = key(space.id, taskId, target)
  await db.insert(spaceReminder).values({ id, organizationId: space.id, taskId, userId: target.userId }).onConflictDoNothing()
  const envelope = await seal(purpose(), id)
  await queue.send(SPACE_REMINDER_TOPIC, envelope, { idempotencyKey: id, delaySeconds: delay, retentionSeconds: delay * 3 })
}

const attemptReminder = async (space: Place, taskId: string) => {
  try {
    await queueReminder(space, taskId)
  } catch (error) {
    console.error('[t-board] reminder delivery could not be scheduled:', databaseFailure(error))
  }
}

export const planReminder = (space: Place, taskId: string) => {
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
    .select({
      task: spaceReminder.taskId,
      space: { id: organization.id, path: organization.slug },
      created: spaceReminder.createdAt,
    })
    .from(spaceReminder)
    .innerJoin(organization, eq(organization.id, spaceReminder.organizationId))
    .where(and(eq(spaceReminder.id, id), isNull(spaceReminder.sentAt)))
  const record = records.at(0)
  if (!record || record.created.getTime() + delay * 1000 > Date.now()) {
    return
  }
  const { space, task } = record
  const target = await waitingFor(space, task)
  if (!target || key(space.id, task, target) !== id) {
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
    await sendEmail(reminderEmail(recipient.email, APP_URL + threadPath(space.path, target.channel, task)), id)
    await tx.update(spaceReminder).set({ sentAt: new Date() }).where(eq(spaceReminder.id, id))
  })
}
