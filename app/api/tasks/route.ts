import { admit, cursorParam, workspaceRoute } from '@/lib/api-route'
import type { TasksPage } from '@/lib/tasks/page'
import { taskPage } from '@/lib/tasks/queries'

export const GET = workspaceRoute(async ({ member, query, access }): Promise<TasksPage> => {
  const channel = query.get('channel') ?? ''
  admit(channel !== '', 400)
  admit(access.canRead(channel), 404)
  return await taskPage(member, access, { channel, after: cursorParam(query, 'dopo') })
})
