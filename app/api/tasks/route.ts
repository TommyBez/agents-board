import { admit, cursorParam, workspaceRoute } from '@/lib/api-route'
import { taskPage } from '@/lib/tasks/queries'

export const GET = workspaceRoute(async ({ member, query, access }) => {
  const channel = query.get('channel') ?? ''
  admit(channel !== '', 400)
  admit(access.canRead(channel), 404)
  return await taskPage(member, access, { channel, after: cursorParam(query, 'dopo') })
})
