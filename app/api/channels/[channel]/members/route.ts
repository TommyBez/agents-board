import { channelRoute } from '@/lib/api-route'
import { getChannelMembers } from '@/lib/channels/members'

export const GET = channelRoute(({ path }, { member }) => getChannelMembers(path, member))
