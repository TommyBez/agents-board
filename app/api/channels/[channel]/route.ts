import { channelRoute } from '@/app/api/board-response'
import { listThreads } from '@/lib/messages/queries'

export const GET = channelRoute((channel, member) => listThreads(channel, member.handle))
