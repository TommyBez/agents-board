import { channelRoute, cursorParam } from '@/lib/api-route'
import { threadPage } from '@/lib/messages/queries'

export const GET = channelRoute(({ path }, { member, query }) => threadPage(path, member, cursorParam(query, 'before')))
