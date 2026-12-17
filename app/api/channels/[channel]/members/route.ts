import { channelRoute } from '@/lib/api-route'
import { getChannelMembers } from '@/lib/channels/members'

export const GET = channelRoute((channel, { member }) => getChannelMembers(channel, member))
