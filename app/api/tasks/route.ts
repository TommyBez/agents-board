import { cursorParam, invalid, sameAsMissing, workspaceRoute } from '@/lib/api-route'
import { taskPage } from '@/lib/tasks/queries'
import type { TasksPage } from '@/lib/tasks/queries'

export const GET = workspaceRoute(async ({ member, query, access }): Promise<TasksPage> => {
  const channel = query.get('channel') ?? ''
  if (!channel) {
    throw invalid()
  }
  if (!access.canRead(channel)) {
    throw sameAsMissing()
  }
  return await taskPage(member, access, { channel, after: cursorParam(query, 'dopo') })
})
