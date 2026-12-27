import 'server-only'
import { eq, isNotNull } from 'drizzle-orm'

import { DEV_PROFILE, SYSTEM_HANDLE } from '@/lib/agents'
import { settleAll } from '@/lib/batches'
import { team } from '@/lib/board'
import { collectPages } from '@/lib/board/pages'
import { cancelSchedules } from '@/lib/board/schedules'
import { readableChannel } from '@/lib/channels/visibility'
import type { GrantHolder } from '@/lib/connections/revoke'
import { db } from '@/lib/db'
import { archivedChannel, spaceChannel } from '@/lib/db/schema'
import { claimForTask } from '@/lib/dev-agent/records'
import { profilesOf } from '@/lib/external-agents'
import { claimToken, recordAssignee } from '@/lib/tasks/commands'
import { closeDecisions, latestDecisions, withdrawDecision } from '@/lib/tasks/decisions'
import type { Decision } from '@/lib/tasks/decisions'
import { isStopped, stoppedTasks } from '@/lib/tasks/permissions'
import { taskQueuePage } from '@/lib/tasks/queue'
import { taskSnapshot } from '@/lib/tasks/snapshot'
import type { TaskSnapshot } from '@/lib/tasks/snapshot'
import { ANSWERER_LABEL, stopOf } from '@/lib/tasks/stops'

import { withExactMentions } from './directory'
import { contactOf } from './membership'
import type { Contact } from './membership'
import type { Space } from './model'
import { planReminder } from './reminders'

const channelsOf = async (spaceId: string): Promise<Set<string>> => {
  const rows = await db.select({ path: spaceChannel.path }).from(spaceChannel).where(eq(spaceChannel.organizationId, spaceId))
  return new Set(rows.map(({ path }) => path))
}

const openTasks = async (channels: ReadonlySet<string>): Promise<TaskSnapshot[]> => {
  const { items } = await collectPages(async (after) => {
    const { tasks, next } = await taskQueuePage(team, { state: 'open', after, limit: 100 })
    const inSpace = tasks.filter(({ message }) => channels.has(message.channel))
    return { items: inSpace.flatMap(({ message }) => taskSnapshot(message) ?? []), cursor: next }
  })
  return items
}

export interface ChannelWork {
  path: string
  name: string
  archived: boolean
  tasks: TaskSnapshot[]
}

export const openWork = async (spaceId: string): Promise<ChannelWork[]> => {
  const channels = await db
    .select({ path: spaceChannel.path, name: spaceChannel.name, archived: isNotNull(archivedChannel.path).mapWith(Boolean) })
    .from(spaceChannel)
    .leftJoin(archivedChannel, eq(archivedChannel.path, spaceChannel.path))
    .where(eq(spaceChannel.organizationId, spaceId))
    .orderBy(spaceChannel.name)
  const tasks = await openTasks(new Set(channels.map(({ path }) => path)))
  return channels
    .map((channel) => ({ ...channel, tasks: tasks.filter(({ root }) => root.channel === channel.path) }))
    .filter((channel) => channel.tasks.length > 0)
}

interface Departure {
  space: Pick<Space, 'id' | 'path'>
  userId: string
  leaves: (profile: string | null | undefined) => boolean
}

const handBack = async ({ root, epoch, claimedBy, assignee }: TaskSnapshot, { leaves }: Departure) => {
  if (claimedBy !== null && leaves(claimedBy)) {
    const claim = claimedBy === DEV_PROFILE ? await claimForTask(db, root.id) : { epoch, token: claimToken({ profile: claimedBy }) }
    if (claim !== null) {
      await team.as(claimedBy).tasks.held(root.id, claim).release()
    }
  }
  if (leaves(assignee)) {
    await recordAssignee({ board: team }, root, { for: null, label: null })
  }
}

const settleDecision = async ({ id, assignee }: TaskSnapshot, { space, userId, leaves }: Departure, decision: Decision | undefined) => {
  if (leaves(assignee) || leaves(decision?.requestedBy)) {
    await withdrawDecision(db, team, space.id, id)
  } else if (decision?.deciderId === userId) {
    await closeDecisions(db, space.id, { taskId: id })
  }
}

const passQuestion = async ({ id, root, blocked }: TaskSnapshot, { space }: Departure, manager: Contact) => {
  await team.label(id, { set: { [ANSWERER_LABEL]: manager.handle } })
  planReminder(space, id)
  const channel = await readableChannel(db, root.channel, manager.userId, { organizationId: space.id })
  if (channel && blocked) {
    const text = await withExactMentions(blocked.reason, space, channel, { to: manager.handle })
    await team.as(SYSTEM_HANDLE).reply(id, { text, noSync: true })
  }
}

const handBackTasks = async (channels: ReadonlySet<string>, departure: Departure) => {
  const { space, leaves } = departure
  const tasks = await openTasks(channels)
  const [decisions, manager] = await Promise.all([
    latestDecisions(db, space.id, stoppedTasks(tasks.map(({ root }) => root))),
    contactOf(db, space.id, 'team'),
  ])
  await settleAll(
    tasks.map(async (task) => {
      const { id, root } = task
      await handBack(task, departure)
      if (isStopped(root)) {
        await settleDecision(task, departure, decisions.get(id))
      } else if (manager && leaves(stopOf(root)?.waitsFor)) {
        await passQuestion(task, departure, manager)
      }
    })
  )
}

export const confirmed = async (cleanup: () => Promise<void>): Promise<boolean> => {
  try {
    await cleanup()
    return true
  } catch (error) {
    console.error('[t-board] cleanup not confirmed on Board:', error)
    return false
  }
}

export const silenceAgents = async (spaceId: string, withdrawn: GrantHolder[]): Promise<boolean> =>
  await confirmed(async () => {
    const [channels, ...profiles] = await Promise.all([
      channelsOf(spaceId),
      ...withdrawn.map(async ({ userId, clientId }) => await profilesOf(userId, clientId)),
    ])
    await cancelSchedules({ channels, profiles: new Set(profiles.flatMap((names) => [...names])) })
  })

export const silenceSpace = async (spaceId: string): Promise<boolean> =>
  await confirmed(async () => {
    await cancelSchedules({ channels: await channelsOf(spaceId) })
  })

export const settleDeparture = async (space: Departure['space'], userId: string, paths?: ReadonlySet<string>): Promise<boolean> =>
  await confirmed(async () => {
    const [channels, profiles] = await Promise.all([paths ?? channelsOf(space.id), profilesOf(userId)])
    const leaves: Departure['leaves'] = (profile) => typeof profile === 'string' && profiles.has(profile)
    await settleAll([cancelSchedules({ channels, profiles }), handBackTasks(channels, { space, userId, leaves })])
  })
