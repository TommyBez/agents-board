import { channelRoute } from '@/app/api/board-response'
import { listTasks } from '@/lib/tasks/queries'

export const GET = channelRoute(listTasks)
