import 'server-only'
import { eq, isNotNull } from 'drizzle-orm'

import { DEV_PROFILE } from '@/lib/agents'
import { settleAll } from '@/lib/batches'
import { team } from '@/lib/board'
import { collectPages } from '@/lib/board/pages'
import { cancelSchedules } from '@/lib/board/schedules'
import type { GrantHolder } from '@/lib/connections/revoke'
import { db } from '@/lib/db'
import { archivedChannel, spaceChannel } from '@/lib/db/schema'
import { claimForTask } from '@/lib/dev-agent/records'
import { profilesOf } from '@/lib/external-agents'
import { claimToken, recordAssignee } from '@/lib/tasks/commands'
import { taskQueuePage } from '@/lib/tasks/queue'
import { taskSnapshot } from '@/lib/tasks/snapshot'
import type { TaskSnapshot } from '@/lib/tasks/snapshot'
import { AWAITING_APPROVAL } from '@/lib/tasks/state'

import { withdrawDecisions } from './decisions'
import { isShared } from './identity'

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

const handBack = async (spaceId: string, { root, epoch, claimedBy, assignee, blocked }: TaskSnapshot, leaving: ReadonlySet<string>) => {
  if (claimedBy !== null && leaving.has(claimedBy)) {
    const claim = claimedBy === DEV_PROFILE ? await claimForTask(db, root.id) : { epoch, token: claimToken({ profile: claimedBy }) }
    if (claim !== null) {
      await team.as(claimedBy).tasks.held(root.id, claim).release()
    }
  }
  if (assignee === null || !leaving.has(assignee)) {
    return
  }
  await recordAssignee({ board: team }, root, { for: null, label: null })
  if (isShared(spaceId) && blocked?.kind === AWAITING_APPROVAL) {
    await withdrawDecisions(db, spaceId, { taskId: root.id })
    await team.tasks.unblock(root.id)
  }
}

const handBackTasks = async (spaceId: string, channels: ReadonlySet<string>, leaving: ReadonlySet<string>) => {
  const tasks = await openTasks(channels)
  await settleAll(
    tasks.map(async (task) => {
      await handBack(spaceId, task, leaving)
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

export const settleDeparture = async (spaceId: string, userId: string, paths?: ReadonlySet<string>): Promise<boolean> =>
  await confirmed(async () => {
    const [channels, leaving] = await Promise.all([paths ?? channelsOf(spaceId), profilesOf(userId)])
    await settleAll([cancelSchedules({ channels, profiles: leaving }), handBackTasks(spaceId, channels, leaving)])
  })
