import { channelParam, cursorParam, sameAsMissing, invalid, memberRoute } from '@/lib/api-route'
import { needsChannel } from '@/lib/board/errors'
import { validProject } from '@/lib/tasks/labels'
import { taskPage } from '@/lib/tasks/queries'
import type { TasksPage } from '@/lib/workspace'

export const GET = memberRoute(async ({ member, query }): Promise<TasksPage> => {
  const channel = query.get('channel') || undefined
  const after = cursorParam(query, 'after')
  const project = query.get('project')?.trim() || undefined
  if (project && !validProject(project)) throw invalid('Filtro non valido')
  if (channel) channelParam(channel, 'Filtro non valido')
  try {
    const page = await taskPage(member, channel, after, project)
    if (!page) throw sameAsMissing('Canale non disponibile')
    return page
  } catch (error) {
    if (needsChannel(error)) return { items: [], next: null, channelRequired: true }
    throw error
  }
})
