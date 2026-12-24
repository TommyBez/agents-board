import 'server-only'
import { scopedBoard } from '@/lib/board/scope'
import { channelAccess } from '@/lib/channels/visibility'
import type { ChannelAccess } from '@/lib/channels/visibility'
import { db } from '@/lib/db'
import { listExternalAgentIdentities } from '@/lib/external-agents'
import type { TaskActor, TaskChange } from '@/lib/tasks/commands'
import { actsInPerson } from '@/lib/tasks/policy'
import type { TaskPerson } from '@/lib/tasks/policy'

import { openSpace } from './access'
import { withdrawDecisions } from './decisions'
import { participants, withExactMentions } from './directory'
import { acceptsAssignment, SpaceError } from './model'
import type { Participant, Space } from './model'
import { planReminder } from './reminders'

export interface SpaceActor extends TaskActor {
  shared: { space: Space; live: () => Promise<ChannelAccess> }
}

export interface HumanActor extends SpaceActor {
  access: ChannelAccess
  people: () => Promise<Participant[]>
}

type Writer = Pick<TaskActor, 'profile' | 'person' | 'board' | 'identities' | 'writeText'>
type Person = Pick<TaskPerson, 'userId' | 'handle'>
const unavailable = 'Spazio non disponibile.'

const followTask = async (space: Space, { after }: TaskChange) => {
  const state = after.task?.state
  if (state === 'canceled') {
    await withdrawDecisions(db, space.id, { taskId: after.id })
  }
  if (state === 'ready' || state === 'blocked') {
    planReminder(space, after.id)
  }
}

export const spaceActor = (writer: Writer, space: Space, live: () => Promise<ChannelAccess>): SpaceActor => ({
  ...writer,
  organizationId: space.id,
  shared: { space, live },
  async assignable(path) {
    const access = await live()
    const people = await participants(space, { channel: access.at(path) })
    return new Set(people.filter((person) => acceptsAssignment(space, person, !actsInPerson(writer))).map(({ handle }) => handle))
  },
  taskChanged: async (change) => {
    await followTask(space, change)
  },
})

export const humanActor = async (user: Person, path: string): Promise<HumanActor> => {
  const space = await openSpace(db, user.userId, path)
  if (!space) {
    throw new SpaceError(unavailable)
  }
  return await actorIn(user, space)
}

export const actorIn = async (user: Person, space: Space): Promise<HumanActor> => {
  const access = await channelAccess(db, user.userId, { organizationId: space.id })
  if (!access.canRead(space.path)) {
    throw new SpaceError(unavailable)
  }
  let directory: ReturnType<typeof listExternalAgentIdentities> | undefined
  let people: Promise<Participant[]> | undefined
  const identities = async () => await (directory ??= listExternalAgentIdentities(space.id))
  const writer: Writer = {
    person: { userId: user.userId, handle: user.handle, isAdmin: false },
    profile: user.handle,
    board: scopedBoard(access, user.handle, true, space.path),
    identities,
    writeText: async (path, text) => await withExactMentions(text, space, access.at(path), { identities }),
  }
  const actor = spaceActor(writer, space, async () => {
    const active = await access.recheck()
    if (!active.canRead(space.path)) {
      throw new SpaceError('Non hai più accesso a questo spazio.')
    }
    return active
  })
  return { ...actor, access, people: async () => await (people ??= participants(space, { identities })) }
}
