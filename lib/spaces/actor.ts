import 'server-only'
import { scopedBoard } from '@/lib/board/scope'
import { channelAccess, type ChannelAccess } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import { listExternalAgentIdentities } from '@/lib/external-agents'
import type { TaskActor } from '@/lib/tasks/commands'
import type { TaskPerson } from '@/lib/tasks/policy'
import { spaceFor } from './access'
import { sharedText } from './directory'
import { SpaceError, type Space } from './model'

export interface HumanActor extends TaskActor {
  space: Space
  access: ChannelAccess
  live(): Promise<ChannelAccess>
}

export async function humanActor(user: Pick<TaskPerson, 'userId' | 'handle'>, path: string): Promise<HumanActor> {
  const space = await spaceFor(pool, user.userId, path)
  if (!space) throw new SpaceError('Spazio non disponibile.')
  const access = await channelAccess(pool, user.userId, { organizationId: space.id })
  if (!access.canRead(path)) throw new SpaceError('Spazio non disponibile.')
  let identities: ReturnType<typeof listExternalAgentIdentities> | undefined
  return {
    person: { userId: user.userId, handle: user.handle, isAdmin: false },
    profile: user.handle,
    board: scopedBoard(access, user.handle, true, path),
    access,
    space,
    identities: () => (identities ??= listExternalAgentIdentities(space.id)),
    writeText: (_, text) => sharedText(space, text),
    live: async () => {
      const active = await access.recheck()
      if (!active.canRead(path)) throw new SpaceError('Non hai più accesso a questo spazio.')
      return active
    },
  }
}
