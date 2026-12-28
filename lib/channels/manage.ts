import 'server-only'
import { aliasedTable, and, asc, eq, inArray, isNull } from 'drizzle-orm'

import { personName } from '@/lib/accounts/membership'
import { DEV_PROFILE } from '@/lib/agents'
import { team } from '@/lib/board'
import { cancelSchedules } from '@/lib/board/schedules'
import { db } from '@/lib/db'
import { archivedChannel, channelMember, member, privateChannel, profile, spaceChannel } from '@/lib/db/schema'
import { listExternalAgentIdentities } from '@/lib/external-agents'
import { confirmed, openWork, settleDeparture } from '@/lib/spaces/departure'
import { participants } from '@/lib/spaces/directory'
import { randomHex } from '@/lib/spaces/identity'
import type { Side } from '@/lib/spaces/identity'
import { activeMembership } from '@/lib/spaces/membership'
import { SpaceError } from '@/lib/spaces/model'
import type { Participant, Space } from '@/lib/spaces/model'
import type { SpaceSession } from '@/lib/spaces/session'
import { taskViewer } from '@/lib/tasks/actor'
import { latestDecisions } from '@/lib/tasks/decisions'
import { stoppedTasks, taskPermissions } from '@/lib/tasks/permissions'
import type { TaskPermissions } from '@/lib/tasks/permissions'
import { taskTitle } from '@/lib/tasks/snapshot'
import type { TaskSnapshot } from '@/lib/tasks/snapshot'
import type { TaskState } from '@/lib/tasks/state'
import { stopOf } from '@/lib/tasks/stops'
import type { Stop } from '@/lib/tasks/stops'

import { HOME_CHANNEL, homePath, mayAddToChannel, mayArchiveChannel, mayOpenChannel, mayRemoveFromChannel } from './policy'
import type { Channel } from './visibility'

type Place = Pick<Space, 'id' | 'path' | 'side' | 'manager'>

const MISSING = 'Canale non trovato.'
const MANAGER_ONLY = 'Operazione riservata al gestore.'

export type Opening = { ok: true; channel: Channel } | { ok: false; reason: 'name_taken' | 'team_only' }

export const openChannel = async (
  space: Pick<Place, 'id' | 'path' | 'side'>,
  name: string,
  { userId, isPrivate }: { userId: string; isPrivate: boolean }
): Promise<Opening> => {
  if (!mayOpenChannel(space.side, isPrivate)) {
    return { ok: false, reason: 'team_only' }
  }
  return await db.transaction(async (tx) => {
    const path = `${homePath(space.path)}/${randomHex(4)}`
    const opened = await tx
      .insert(spaceChannel)
      .values({ path, organizationId: space.id, name })
      .onConflictDoNothing({ target: [spaceChannel.organizationId, spaceChannel.name] })
      .returning({ path: spaceChannel.path })
    if (!opened.length) {
      return { ok: false, reason: 'name_taken' }
    }
    if (isPrivate) {
      await tx.insert(privateChannel).values({ path, ownerUserId: userId })
      await tx.insert(channelMember).values({ path, userId })
    }
    await team.createChannel(path)
    return { ok: true, channel: { path, name, isPrivate, space: space.path } }
  })
}

const named = ({ id }: Pick<Place, 'id'>, name: string) => and(eq(spaceChannel.organizationId, id), eq(spaceChannel.name, name))

const privateChannelNamed = async (space: Pick<Place, 'id'>, name: string, viewerId: string) => {
  const [channel] = await db
    .select({ path: privateChannel.path, ownerUserId: privateChannel.ownerUserId })
    .from(privateChannel)
    .innerJoin(spaceChannel, eq(spaceChannel.path, privateChannel.path))
    .leftJoin(archivedChannel, eq(archivedChannel.path, privateChannel.path))
    .where(and(named(space, name), isNull(archivedChannel.path)))
  if (channel === undefined) {
    return null
  }
  const members = await db
    .select({ userId: channelMember.userId, handle: profile.handle })
    .from(channelMember)
    .innerJoin(profile, eq(profile.userId, channelMember.userId))
    .where(eq(channelMember.path, channel.path))
  return { ...channel, members, isMember: members.some(({ userId }) => userId === viewerId) }
}

const personIn = async (space: Pick<Place, 'id'>, handle: string) => {
  const [person] = await db
    .select({ userId: activeMembership.userId })
    .from(activeMembership)
    .innerJoin(profile, eq(profile.userId, activeMembership.userId))
    .where(and(eq(activeMembership.id, space.id), eq(profile.handle, handle)))
  return person
}

export type Addition = { ok: true } | { ok: false; reason: 'not_found' | 'team_only' | 'not_in_space' | 'already_in' }

export const addToChannel = async (userId: string, space: Pick<Place, 'id' | 'side'>, name: string, handle: string): Promise<Addition> => {
  const channel = await privateChannelNamed(space, name, userId)
  if (channel?.isMember !== true) {
    return { ok: false, reason: 'not_found' }
  }
  if (!mayAddToChannel({ side: space.side, isMember: channel.isMember })) {
    return { ok: false, reason: 'team_only' }
  }
  const person = await personIn(space, handle)
  if (person === undefined) {
    return { ok: false, reason: 'not_in_space' }
  }
  const added = await db
    .insert(channelMember)
    .values({ path: channel.path, userId: person.userId })
    .onConflictDoNothing()
    .returning({ userId: channelMember.userId })
  return added.length ? { ok: true } : { ok: false, reason: 'already_in' }
}

export const removeFromChannel = async (
  userId: string,
  space: Place,
  name: string,
  handle: string
): Promise<{ left: boolean; stopped: boolean }> => {
  const channel = await privateChannelNamed(space, name, userId)
  if (!channel || !(space.manager || channel.isMember)) {
    throw new SpaceError(MISSING)
  }
  const { path, ownerUserId, members, isMember } = channel
  const target = members.find((person) => person.handle === handle)?.userId
  if (target === undefined) {
    throw new SpaceError(`Nessuna persona con handle ${handle} in questo canale.`)
  }
  if (!mayRemoveFromChannel({ userId, manager: space.manager, isMember }, { ownerUserId, target })) {
    throw new SpaceError('Solo chi ha creato il canale e il gestore possono rimuovere altre persone.')
  }
  await db.delete(channelMember).where(and(eq(channelMember.path, path), eq(channelMember.userId, target)))
  return { left: target === userId, stopped: await settleDeparture(space, target, new Set([path])) }
}

const managedChannel = async (space: Place, name: string): Promise<string> => {
  if (!space.manager) {
    throw new SpaceError(MANAGER_ONLY)
  }
  const [channel] = await db.select({ path: spaceChannel.path }).from(spaceChannel).where(named(space, name))
  if (channel === undefined) {
    throw new SpaceError(MISSING)
  }
  return channel.path
}

export const archiveChannel = async (userId: string, space: Place, name: string): Promise<{ stopped: boolean }> => {
  const path = await managedChannel(space, name)
  if (!mayArchiveChannel(space, name)) {
    throw new SpaceError(`#${HOME_CHANNEL} non si può archiviare.`)
  }
  await db.insert(archivedChannel).values({ path, archivedBy: userId }).onConflictDoNothing()
  return {
    stopped: await confirmed(async () => {
      await cancelSchedules({ channels: new Set([path]) })
    }),
  }
}

export const restoreChannel = async (space: Place, name: string): Promise<void> => {
  const path = await managedChannel(space, name)
  const restored = await db.delete(archivedChannel).where(eq(archivedChannel.path, path)).returning({ path: archivedChannel.path })
  if (!restored.length) {
    throw new SpaceError('Questo canale non è archiviato.')
  }
}

export interface ListedTask {
  id: string
  title: string
  state: TaskState
  assignee: string | null
  stop: Stop | null
}

export interface OpenTask extends ListedTask {
  epoch: number
  can: Pick<TaskPermissions, 'assign' | 'unblock' | 'withdraw' | 'cancel'>
}

export interface PrivateChannelRow {
  name: string
  owner: string | null
  members: { handle: string; name: string; side: Side }[]
  receivers: Participant[]
  tasks: OpenTask[]
}

export interface ArchivedChannelRow {
  name: string
  isPrivate: boolean
  archivedAt: Date
  archivedBy: string | null
  openTasks: number
}

export interface ChannelWorkRow {
  name: string
  archived: boolean
  reads: boolean
  tasks: (ListedTask & { covered: boolean })[]
}

const owner = aliasedTable(profile, 'owner')
const archivist = aliasedTable(profile, 'archivist')

const membersByChannel = async (spaceId: string, paths: string[]) => {
  const members = await db
    .select({ path: channelMember.path, handle: profile.handle, name: personName, side: member.side })
    .from(channelMember)
    .innerJoin(profile, eq(profile.userId, channelMember.userId))
    .innerJoin(member, and(eq(member.userId, channelMember.userId), eq(member.organizationId, spaceId)))
    .where(inArray(channelMember.path, paths))
    .orderBy(asc(channelMember.addedAt))
  return Map.groupBy(members, ({ path }) => path)
}

const receiversAmong = (present: Participant[], members: readonly { handle: string }[], reads: boolean): Participant[] => {
  const inside = new Set(members.map(({ handle }) => handle))
  return present.filter(({ handle, via, canWrite }) => canWrite && (handle === DEV_PROFILE ? reads : inside.has(via ?? handle)))
}

export const channelsForManager = async (
  session: SpaceSession
): Promise<{ closed: PrivateChannelRow[]; archived: ArchivedChannelRow[]; work: ChannelWorkRow[] }> => {
  const { space, access, agents } = session
  const [channels, work, identities] = await Promise.all([
    db
      .select({
        path: spaceChannel.path,
        name: spaceChannel.name,
        privatePath: privateChannel.path,
        owner: owner.handle,
        archivedAt: archivedChannel.archivedAt,
        archivedBy: archivist.handle,
      })
      .from(spaceChannel)
      .leftJoin(privateChannel, eq(privateChannel.path, spaceChannel.path))
      .leftJoin(owner, eq(owner.userId, privateChannel.ownerUserId))
      .leftJoin(archivedChannel, eq(archivedChannel.path, spaceChannel.path))
      .leftJoin(archivist, eq(archivist.userId, archivedChannel.archivedBy))
      .where(eq(spaceChannel.organizationId, space.id))
      .orderBy(spaceChannel.name),
    openWork(space.id),
    listExternalAgentIdentities(space.id),
  ])
  const tasksIn = new Map(work.map(({ path, tasks }) => [path, tasks]))
  const closed = channels.filter(({ privatePath, archivedAt }) => privatePath !== null && archivedAt === null)
  const stopped = stoppedTasks(work.flatMap(({ tasks }) => tasks.map(({ root }) => root)))
  const [people, present, decisions] = await Promise.all([
    membersByChannel(
      space.id,
      closed.map(({ path }) => path)
    ),
    participants(space, { agents, identities: async () => await Promise.resolve(identities) }),
    latestDecisions(db, space.id, stopped),
  ])
  const viewer = taskViewer(session)
  const listedTask = ({ id, root, state, assignee }: TaskSnapshot): ListedTask => ({
    id,
    title: taskTitle(root),
    state,
    assignee,
    stop: stopOf(root, decisions.get(id)),
  })
  const openTask = (task: TaskSnapshot, reads: boolean): OpenTask => {
    const { id, root, epoch } = task
    const { assign, unblock, withdraw, cancel } = taskPermissions(root, viewer, { identities, decision: decisions.get(id), reads })
    return { ...listedTask(task), epoch, can: { assign, unblock, withdraw, cancel } }
  }
  const workers = new Set(present.filter(({ canWrite }) => canWrite).map(({ handle }) => handle))
  return {
    closed: closed.map(({ path, name, owner: handle }) => {
      const reads = access.canRead(path)
      const members = (people.get(path) ?? []).map(({ handle: person, name: full, side }) => ({ handle: person, name: full, side }))
      return {
        name,
        owner: handle,
        members,
        receivers: receiversAmong(present, members, reads),
        tasks: (tasksIn.get(path) ?? []).map((task) => openTask(task, reads)),
      }
    }),
    archived: channels
      .flatMap(({ path, name, privatePath, archivedAt, archivedBy }) =>
        archivedAt ? [{ name, isPrivate: privatePath !== null, archivedAt, archivedBy, openTasks: tasksIn.get(path)?.length ?? 0 }] : []
      )
      .toSorted((a, b) => b.archivedAt.getTime() - a.archivedAt.getTime()),
    work: work.map(({ path, name, archived, tasks }) => ({
      name,
      archived,
      reads: access.canRead(path),
      tasks: tasks.map((task) => ({
        ...listedTask(task),
        assignee: task.claimedBy ?? task.assignee,
        covered: workers.has(task.claimedBy ?? task.assignee ?? ''),
      })),
    })),
  }
}
