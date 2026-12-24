import 'server-only'
import { listExternalAgentIdentities } from '@/lib/external-agents'
import { mentionable } from '@/lib/spaces/directory'
import type { SpaceSession } from '@/lib/spaces/session'
import type { Directory } from '@/lib/types'

export const channelDirectory = async ({ member, space, access: { channels }, agents }: SpaceSession): Promise<Directory> => {
  const known = listExternalAgentIdentities(space.id)
  const presence = { agents, identities: async () => await known }
  const closed = channels.filter(({ isPrivate }) => isPrivate)
  const [everyone, ...members] = await Promise.all([
    mentionable(space, presence),
    ...closed.map(async (channel) => await mentionable(space, { ...presence, channel })),
  ])
  return {
    viewer: member.handle,
    channels: channels.map(({ name, isPrivate }) => ({ name, isPrivate })),
    everyone,
    private: Object.fromEntries(closed.map(({ name }, i) => [name, members[i]])),
  }
}
