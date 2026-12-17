import { cursorParam, invalid, sameAsMissing, workspaceRoute } from '@/lib/api-route'
import { needsChannel } from '@/lib/board/errors'
import { validProject } from '@/lib/tasks/labels'
import { taskPage } from '@/lib/tasks/queries'
import type { TasksPage } from '@/lib/workspace'

export const GET = workspaceRoute(async ({ member, query, access }): Promise<TasksPage> => {
  const channel = query.get('channel') || undefined
  const project = query.get('project')?.trim() || undefined
  if (project && !validProject(project)) throw invalid()
  if (channel && !access.canRead(channel)) throw sameAsMissing()
  try {
    return await taskPage(member, access, { channel, after: cursorParam(query), project })
  } catch (error) {
    if (needsChannel(error)) return { items: [], next: null, channelRequired: true }
    throw error
  }
})
