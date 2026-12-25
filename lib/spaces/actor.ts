import 'server-only'
import { runAfterResponse } from '@/lib/after-response'
import { scopedBoard } from '@/lib/board/scope'
import { channelAccess } from '@/lib/channels/visibility'
import type { ChannelAccess } from '@/lib/channels/visibility'
import { db } from '@/lib/db'
import { listExternalAgentIdentities } from '@/lib/external-agents'
import type { TaskActor, TaskWriter } from '@/lib/tasks/commands'
import { actsInPerson } from '@/lib/tasks/policy'
import type { TaskPerson } from '@/lib/tasks/policy'
import { demand } from '@/lib/user-error'

import { openSpace } from './access'
import { withdrawDecisions } from './decisions'
import { participants, sharedText } from './directory'
import { acceptsAssignment } from './model'
import type { Participant, Space } from './model'
import { planReminder } from './reminders'

export interface SpaceActor extends TaskActor {
  shared: { space: Space; live: () => Promise<ChannelAccess> }
}

export interface HumanActor extends SpaceActor {
  people: () => Promise<Participant[]>
}

type Person = Pick<TaskPerson, 'userId' | 'handle'>
const unavailable = 'Spazio non disponibile.'

export const spaceActor = <W extends TaskWriter>(writer: W, space: Space, live: () => Promise<ChannelAccess>): SpaceActor & W => ({
  ...writer,
  organizationId: space.id,
  shared: { space, live },
  async assignable() {
    const people = await participants(space)
    return new Set(people.filter((person) => acceptsAssignment(space, person, !actsInPerson(writer))).map(({ handle }) => handle))
  },
  async taskChanged({ after }) {
    const state = after.task?.state
    if (state === 'canceled') {
      await withdrawDecisions(db, space.id, 'taskId', after.id)
    }
    if (state === 'ready' || state === 'blocked') {
      runAfterResponse(planReminder(space, after.id))
    }
  },
})

export const humanActor = async (user: Person, path: string): Promise<HumanActor> => {
  const space = await openSpace(user.userId, path)
  demand(space, unavailable)
  return await actorIn(user, space)
}

export const actorIn = async (user: Person, space: Space): Promise<HumanActor> => {
  const access = await channelAccess(db, user.userId, { organizationId: space.id })
  demand(access.canRead(space.path), unavailable)
  let directory: ReturnType<typeof listExternalAgentIdentities> | undefined
  let people: Promise<Participant[]> | undefined
  const identities = async () => await (directory ??= listExternalAgentIdentities(space.id))
  const writer: TaskWriter = {
    person: { userId: user.userId, handle: user.handle, isAdmin: false },
    profile: user.handle,
    board: scopedBoard(access, user.handle, true, space.path),
    identities,
    writeText: async (_, text) => await sharedText(space, text),
  }
  const actor = spaceActor(writer, space, async () => {
    const active = await access.recheck()
    demand(active.canRead(space.path), 'Non hai più accesso a questo spazio.')
    return active
  })
  return { ...actor, people: async () => await (people ??= participants(space, identities())) }
}
