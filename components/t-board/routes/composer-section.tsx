import 'server-only'
import { actors, directory, spaceSession, viewerActor } from '@/app/spazi/[space]/workspace'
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
    suggestion: space.example,
    contacts: people
      .filter(({ contact, handle }) => contact && handle !== member.handle)
      .map(({ handle, name, kind, side, manager }) => ({
        handle,
        name,
        kind,
        role: `${sideTitle(side, space.name)}${manager ? ' · Gestore' : ''}`,
      })),
    mayConnect: space.canConnect,
    mayInvite: space.manager,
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
  />
)
