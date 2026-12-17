import { channelRoute, cursorParam } from '@/lib/api-route'
import { threadPage } from '@/lib/messages/queries'

export const GET = channelRoute((channel, { member, query }) => threadPage(channel, member, cursorParam(query)))
