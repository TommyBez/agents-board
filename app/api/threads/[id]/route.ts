import { apiMember, boardJson } from '@/app/api/board-response'
import { asBoardError } from '@/lib/board/errors'
import { readThread } from '@/lib/messages/queries'

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const member = await apiMember()
  if (member instanceof Response) return member
  const { id } = await params
  const after = new URL(request.url).searchParams.get('after') || undefined
  if (after && !/^[\w-]{1,128}$/.test(after)) return boardJson({ error: 'Pagina non valida' }, 400)
  try {
    const thread = await readThread(id, member, after)
    return thread ? boardJson(thread) : boardJson({ error: 'not found' }, 404)
  } catch (error) {
    if (asBoardError(error)?.code === 'invalid_after') return boardJson({ error: 'Pagina non disponibile' }, 400)
    throw error
  }
}
