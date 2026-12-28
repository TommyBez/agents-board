import 'server-only'
import { eq, isNotNull } from 'drizzle-orm'

import { DEV_PROFILE, isDevActorId } from '@/lib/agents'
import { settleAll } from '@/lib/batches'
import { team } from '@/lib/board'
import { collectPages } from '@/lib/board/pages'
import { cancelSchedules } from '@/lib/board/schedules'
import type { GrantHolder } from '@/lib/connections/revoke'
import { db } from '@/lib/db'
import { archivedChannel, spaceChannel } from '@/lib/db/schema'
import { takeFromDev } from '@/lib/dev-agent/app'
import { lastGiver } from '@/lib/dev-agent/records'
import { listExternalAgentIdentities, profilesOf } from '@/lib/external-agents'
import { claimToken, passQuestion, recordAssignee } from '@/lib/tasks/commands'
import { closeDecisions, latestDecisions, withdrawDecision } from '@/lib/tasks/decisions'
import { isStopped, mayAnswer, stoppedTasks } from '@/lib/tasks/permissions'
import { taskQueuePage } from '@/lib/tasks/queue'
import { taskSnapshot } from '@/lib/tasks/snapshot'
import type { TaskSnapshot } from '@/lib/tasks/snapshot'
import { stopOf } from '@/lib/tasks/stops'

import { allowedByLevel } from './internal-agents'
import { contactOf } from './membership'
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

type SettledSpace = Pick<Space, 'id' | 'path'>

interface Exclusion {
  leaves: (profile: string | null | undefined) => boolean
  mayGiveDev: (giver: string | null) => boolean
}

const handBack = async ({ root, epoch, claimedBy, assignee }: TaskSnapshot, { leaves }: Exclusion) => {
  if (claimedBy !== null && leaves(claimedBy)) {
    await team
      .as(claimedBy)
      .tasks.held(root.id, { epoch, token: claimToken({ profile: claimedBy }) })
      .release()
  }
  if (leaves(assignee)) {
    await recordAssignee({ board: team }, root, { for: null, label: null })
  }
}

const isTakenFromDev = async ({ root }: TaskSnapshot, { mayGiveDev }: Exclusion): Promise<boolean> =>
  isDevActorId(root.task.for) && !mayGiveDev(await lastGiver(db, root.id))

const settleTasks = async (space: SettledSpace, channels: ReadonlySet<string>, exclusion: Exclusion) => {
  const { leaves } = exclusion
  const tasks = await openTasks(channels)
  const [decisions, manager, identities] = await Promise.all([
    latestDecisions(db, space.id, stoppedTasks(tasks.map(({ root }) => root))),
    contactOf(db, space.id, 'team'),
    listExternalAgentIdentities(space.id),
  ])
  await settleAll(
    tasks.map(async (task) => {
      const { id, root, assignee } = task
      const decision = decisions.get(id)
      const takenFromDev = await isTakenFromDev(task, exclusion)
      await (takenFromDev ? takeFromDev(root) : handBack(task, exclusion))
      if (!isStopped(root)) {
        const { waitsFor = null } = stopOf(root) ?? {}
        if (
          manager &&
          waitsFor !== null &&
          (leaves(waitsFor) || (takenFromDev && !mayAnswer(root, waitsFor, manager.handle, identities)))
        ) {
          await passQuestion(space, root, manager)
          planReminder(space, id)
        }
      } else if (takenFromDev || leaves(assignee) || leaves(decision?.requestedBy)) {
        await withdrawDecision(db, team, space.id, id)
      } else if (leaves(decision?.handle)) {
        await closeDecisions(db, space.id, { taskId: id })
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

export const settleDeparture = async (space: SettledSpace, userId: string, paths?: ReadonlySet<string>): Promise<boolean> =>
  await confirmed(async () => {
    const [channels, profiles] = await Promise.all([paths ?? channelsOf(space.id), profilesOf(userId)])
    const exclusion: Exclusion = {
      leaves: (profile) => typeof profile === 'string' && profiles.has(profile),
      mayGiveDev: (giver) => giver !== userId,
    }
    await settleAll([cancelSchedules({ channels, profiles }), settleTasks(space, channels, exclusion)])
  })

export const settleInternalAgents = async (space: SettledSpace): Promise<boolean> =>
  await confirmed(async () => {
    const [channels, allowed] = await Promise.all([channelsOf(space.id), allowedByLevel(db, DEV_PROFILE, space.id)])
    const exclusion: Exclusion = {
      leaves: () => false,
      mayGiveDev: (giver) => giver !== null && allowed.has(giver),
    }
    const work = [settleTasks(space, channels, exclusion)]
    if (allowed.size === 0) {
      work.push(cancelSchedules({ channels, profiles: new Set([DEV_PROFILE]) }))
    }
    await settleAll(work)
  })
