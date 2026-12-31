import 'server-only'
import { Users } from 'lucide-react'

import { actors, boardExternalSync, channelMembers, directory, followed, workspaceSession } from '@/app/spaces/[space]/workspace'
import { boardDeployment } from '@/lib/board/connection'

import { ArchiveChannelButton } from '../archive-channel-button'
import { FollowChannelButton } from '../follow-channel-button'
import { PeopleButton } from '../people-dialog'

interface ChannelActionProps {
  space: string
  channel: string
}

export const ChannelPeopleAction = async ({ space, channel }: ChannelActionProps) => {
  const [members, { member, space: place, preview }] = await Promise.all([channelMembers(space, channel), workspaceSession(space)])
  const common = {
    people: { scope: 'channel' as const },
    channel,
    directory: directory(space),
    readOnly: preview,
    scheduledFiles: boardDeployment().scheduledFiles,
    externalSync: boardExternalSync(),
  }
  if (!members.isPrivate) {
    return (
      <PeopleButton {...common} aria-label="People and agents in the channel" title="People and agents in the channel" className="icon-btn">
        <Users />
      </PeopleButton>
    )
  }
  const count = members.members.length
  return (
    <PeopleButton
      {...common}
      management={{ client: place.name, data: members, viewer: member.handle, actors: actors(space) }}
      aria-label={`Members of #${channel} (${count})`}
      title="Members and agents in the channel"
      className="button small text-muted-foreground"
    >
      <Users />
      {count}
    </PeopleButton>
  )
}

export const FollowChannelAction = async ({ space, channel }: ChannelActionProps) => {
  const channels = await followed(space)
  return <FollowChannelButton channel={channel} followed={channels.includes(channel)} />
}

export const ArchiveChannelAction = async ({ space, channel }: ChannelActionProps) => {
  const { viewerMayArchive } = await channelMembers(space, channel)
  return viewerMayArchive && <ArchiveChannelButton channel={channel} />
}
