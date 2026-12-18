import 'server-only'
import { actors, channelMembers, followed, workspaceSession } from '@/app/(interno)/workspace'
import { ArchiveChannelButton } from '../archive-channel-button'
import { ChannelMembers } from '../channel-members'
import { FollowChannelButton } from '../follow-channel-button'

export async function ChannelMembersAction({ channel }: { channel: string }) {
  const [members, { member }] = await Promise.all([channelMembers(channel), workspaceSession()])
  return members.isPrivate && <ChannelMembers channel={channel} data={members} viewer={member.handle} actors={actors()} />
}

export async function FollowChannelAction({ channel }: { channel: string }) {
  return <FollowChannelButton channel={channel} followed={(await followed()).includes(channel)} />
}

export async function ArchiveChannelAction({ channel }: { channel: string }) {
  return (await channelMembers(channel)).viewerMayArchive && <ArchiveChannelButton channel={channel} />
}
