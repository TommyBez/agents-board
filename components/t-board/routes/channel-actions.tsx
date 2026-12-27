import 'server-only'
import { actors, channelMembers, followed, workspaceSession } from '@/app/spazi/[space]/workspace'

import { ArchiveChannelButton } from '../archive-channel-button'
import { ChannelMembers } from '../channel-members'
import { FollowChannelButton } from '../follow-channel-button'

interface ChannelActionProps {
  space: string
  channel: string
}

export const ChannelMembersAction = async ({ space, channel }: ChannelActionProps) => {
  const [members, { member, space: place }] = await Promise.all([channelMembers(space, channel), workspaceSession(space)])
  return (
    members.isPrivate && (
      <ChannelMembers channel={channel} client={place.name} data={members} viewer={member.handle} actors={actors(space)} />
    )
  )
}

export const FollowChannelAction = async ({ space, channel }: ChannelActionProps) => {
  const channels = await followed(space)
  return <FollowChannelButton channel={channel} followed={channels.includes(channel)} />
}

export const ArchiveChannelAction = async ({ space, channel }: ChannelActionProps) => {
  const { isPrivate, viewerMayArchive } = await channelMembers(space, channel)
  return viewerMayArchive && <ArchiveChannelButton channel={channel} className={isPrivate ? '@max-md:hidden' : undefined} />
}
