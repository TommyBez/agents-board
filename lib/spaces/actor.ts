import 'server-only'
import { scopedBoard } from '@/lib/board/scope'
import { channelAccess, type ChannelAccess } from '@/lib/channels/visibility'
import { db, pool } from '@/lib/db'
import { listExternalAgentIdentities } from '@/lib/external-agents'
import type { TaskActor, TaskChange } from '@/lib/tasks/commands'
import { actsInPerson, type TaskPerson } from '@/lib/tasks/policy'
import { openSpace } from './access'
import { withdrawDecisions } from './decisions'
import { participants, sharedText } from './directory'
import { acceptsAssignment, SpaceError, type Participant, type Space } from './model'
import { planReminder } from './reminders'

export interface SpaceActor extends TaskActor {
  shared: { space: Space; live(): Promise<ChannelAccess> }
}

export interface HumanActor extends SpaceActor {
  access: ChannelAccess
  people(): Promise<Participant[]>
}

type Writer = Pick<TaskActor, 'profile' | 'person' | 'board' | 'identities' | 'writeText'>
type Person = Pick<TaskPerson, 'userId' | 'handle'>
const unavailable = 'Spazio non disponibile.'

async function followTask(space: Space, { after }: TaskChange) {
  const state = after.task?.state
  if (state === 'canceled') await withdrawDecisions(db, space.id, { taskId: after.id })
  if (state === 'ready' || state === 'blocked') planReminder(space, after.id)
}

export function spaceActor(writer: Writer, space: Space, live: () => Promise<ChannelAccess>): SpaceActor {
  return {
    ...writer,
    organizationId: space.id,
    shared: { space, live },
    async assignable() {
      const people = await participants(space)
      return new Set(people.filter((person) => acceptsAssignment(space, person, !actsInPerson(writer))).map(({ handle }) => handle))
    },
    taskChanged: (change) => followTask(space, change),
  }
}

export async function humanActor(user: Person, path: string): Promise<HumanActor> {
  const space = await openSpace(pool, user.userId, path)
  if (!space) throw new SpaceError(unavailable)
  return actorIn(user, space)
}

export async function actorIn(user: Person, space: Space): Promise<HumanActor> {
  const access = await channelAccess(pool, user.userId, { organizationId: space.id })
  if (!access.canRead(space.path)) throw new SpaceError(unavailable)
  let directory: ReturnType<typeof listExternalAgentIdentities> | undefined
  let people: Promise<Participant[]> | undefined
  const identities = () => (directory ??= listExternalAgentIdentities(space.id))
  const writer: Writer = {
    person: { userId: user.userId, handle: user.handle, isAdmin: false },
    profile: user.handle,
    board: scopedBoard(access, user.handle, true, space.path),
    identities,
    writeText: (_, text) => sharedText(space, text),
  }
  const actor = spaceActor(writer, space, async () => {
    const active = await access.recheck()
    if (!active.canRead(space.path)) throw new SpaceError('Non hai più accesso a questo spazio.')
    return active
  })
  return { ...actor, access, people: () => (people ??= participants(space, identities())) }
}
