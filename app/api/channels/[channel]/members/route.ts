import { channelRoute } from '@/app/api/board-response'
import { getChannelMembers } from '@/lib/channels/members'

export const GET = channelRoute((channel, member) => getChannelMembers(channel, member.userId))
