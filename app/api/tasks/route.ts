import { apiMember, boardJson } from '@/app/api/board-response'
import { asBoardError } from '@/lib/board/errors'
import { CHANNEL_PATTERN } from '@/lib/channels/policy'
import { validProject } from '@/lib/tasks/fields'
import { taskPage } from '@/lib/tasks/queries'

export async function GET(request: Request) {
  const viewer = await apiMember()
  if (viewer instanceof Response) return viewer
  const params = new URL(request.url).searchParams
  const channel = params.get('channel') || undefined
  const after = params.get('after') || undefined
  const project = params.get('project')?.trim() || undefined
  if ((project && !validProject(project)) || (channel && !CHANNEL_PATTERN.test(channel)) || (after && after.length > 512))
    return boardJson({ error: 'Filtro non valido' }, 400)
  try {
    const page = await taskPage(viewer, channel, after, project)
    return page ? boardJson(page) : boardJson({ error: 'Canale non disponibile' }, 404)
  } catch (error) {
    if (asBoardError(error)?.code === 'invalid_cursor') return boardJson({ error: 'Pagina non disponibile' }, 400)
    if (asBoardError(error)?.code === 'channel_tree_too_large') return boardJson({ items: [], next: null, channelRequired: true })
    throw error
  }
}
