import 'server-only'
import { actors, channelExternalSync, directory, spaceSession, viewerActor } from '@/app/spaces/[space]/workspace'
import { boardDeployment } from '@/lib/board/connection'
import { HOME_CHANNEL } from '@/lib/channels/policy'
import { sideTitle } from '@/lib/spaces/model'

import { ChannelComposer } from '../composer'
import type { Greeting } from '../welcome'

const greetingIn = async (slug: string, channel: string): Promise<Greeting | null> => {
  if (channel !== HOME_CHANNEL) {
    return null
  }
  const { member, space } = await spaceSession(slug)
  if (space.welcomed) {
    return null
  }
  const people = await actors(slug)
  return {
    name: member.firstName,
    purpose: space.purpose,
    contacts: people
      .filter(({ contact, handle }) => contact && handle !== member.handle)
      .map(({ handle, name, kind, side, manager }) => ({
        handle,
        name,
        kind,
        role: `${sideTitle(side, space.name)}${manager ? ' · Manager' : ''}`,
      })),
  }
}

export const ComposerSection = ({ space, channel }: { space: string; channel: string }) => (
  <ChannelComposer
    key={channel}
    channel={channel}
    directory={directory(space)}
    viewer={viewerActor(space)}
    greeting={greetingIn(space, channel)}
    scheduledFiles={boardDeployment().scheduledFiles}
    externalSync={channelExternalSync(space, channel)}
  />
)
