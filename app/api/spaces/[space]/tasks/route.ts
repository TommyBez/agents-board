import { channelIn, cursorParam, invalid, spaceRoute } from '@/lib/api-route'
import { taskPage } from '@/lib/tasks/queries'
import type { TasksPage } from '@/lib/tasks/queries'

export const GET = spaceRoute(async ({ query, session }): Promise<TasksPage> => {
  const channel = query.get('channel') ?? ''
  if (!channel) {
    throw invalid()
  }
  return await taskPage(session, { channel: channelIn(session, channel), after: cursorParam(query, 'after') })
})
