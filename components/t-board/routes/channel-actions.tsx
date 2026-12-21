import 'server-only'
import { actors, channelMembers, followed, workspaceSession } from '@/app/(interno)/workspace'

import { ArchiveChannelButton } from '../archive-channel-button'
import { ChannelMembers } from '../channel-members'
import { FollowChannelButton } from '../follow-channel-button'

export const ChannelMembersAction = async ({ channel }: { channel: string }) => {
  const [members, { member }] = await Promise.all([channelMembers(channel), workspaceSession()])
  return members.isPrivate && <ChannelMembers channel={channel} data={members} viewer={member.handle} actors={actors()} />
}

export const FollowChannelAction = async ({ channel }: { channel: string }) => {
  const channels = await followed()
  return <FollowChannelButton channel={channel} followed={channels.includes(channel)} />
}

export const ArchiveChannelAction = async ({ channel }: { channel: string }) => {
  const { viewerMayArchive } = await channelMembers(channel)
  return viewerMayArchive && <ArchiveChannelButton channel={channel} />
}
