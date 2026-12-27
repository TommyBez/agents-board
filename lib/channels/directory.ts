import 'server-only'
import { listExternalAgentIdentities } from '@/lib/external-agents'
import { mentionable } from '@/lib/spaces/directory'
import type { SpaceSession } from '@/lib/spaces/session'
import type { Directory } from '@/lib/types'

import { audienceLine } from './audience'

export const channelDirectory = async ({ member, space, access: { channels }, agents }: SpaceSession): Promise<Directory> => {
  const known = listExternalAgentIdentities(space.id)
  const presence = { agents, identities: async () => await known }
  const closed = channels.filter(({ isPrivate }) => isPrivate)
  const [everyone, ...members] = await Promise.all([
    mentionable(space, presence),
    ...closed.map(async (channel) => await mentionable(space, { ...presence, channel })),
  ])
  const present = new Map(closed.map(({ name }, i) => [name, members[i]]))
  return {
    viewer: member.handle,
    channels: channels.map(({ name, isPrivate }) => ({
      name,
      isPrivate,
      audience: audienceLine(space, present.get(name)?.people ?? null),
    })),
    everyone,
    private: Object.fromEntries(present),
  }
}
