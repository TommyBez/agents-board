import { channelRoute } from '@/app/api/board-response'
import { listThreads, threadPage } from '@/lib/messages/queries'

export const GET = channelRoute((channel, member, params) => params.has('page')
  ? threadPage(channel, member.handle, params.get('before') || undefined)
  : listThreads(channel, member.handle))
