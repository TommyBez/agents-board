import 'server-only'
import { db } from '@/lib/db'
import type { SessionMember } from '@/lib/session'
import { taskActor } from '@/lib/tasks/actor'
import type { TaskActor } from '@/lib/tasks/actor'

import { openSpace } from './access'
import { participants } from './directory'
import { SpaceError } from './model'
import type { Participant, Space } from './model'
import { sessionIn } from './session'

export interface HumanActor extends TaskActor {
  people: () => Promise<Participant[]>
}

const unavailable = 'Spazio non disponibile.'

export const humanActor = async (member: SessionMember, path: string): Promise<HumanActor> => {
  const space = await openSpace(db, member.userId, path)
  if (!space) {
    throw new SpaceError(unavailable)
  }
  return await actorIn(member, space)
}

export const actorIn = async (member: SessionMember, space: Space): Promise<HumanActor> => {
  const session = await sessionIn(member, space)
  if (!session.access.canRead(space.path)) {
    throw new SpaceError(unavailable)
  }
  const actor = taskActor(session, space.path)
  let people: Promise<Participant[]> | undefined
  return {
    ...actor,
    people: async () => await (people ??= participants(space, { identities: actor.identities })),
    async live() {
      const active = await actor.live()
      if (!active.canRead(space.path)) {
        throw new SpaceError('Non hai più accesso a questo spazio.')
      }
      return active
    },
  }
}
