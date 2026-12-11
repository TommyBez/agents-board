import { apiMember, boardJson } from '@/app/api/board-response'
import { readThread } from '@/lib/messages/queries'

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const member = await apiMember()
  if (member instanceof Response) return member
  const { id } = await params
  const thread = await readThread(id, member)
  return thread ? boardJson(thread) : boardJson({ error: 'not found' }, 404)
}
