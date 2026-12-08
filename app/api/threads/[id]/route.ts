import { BoardError } from '@vercel/board'
import { readThread } from '@/lib/chat'
import { getSessionUser } from '@/lib/session'

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser()
  if (!user) return Response.json({ error: 'Non autenticato' }, { status: 401 })
  const { id } = await params
  try {
    return Response.json(await readThread(id, user.handle))
  } catch (error) {
    if (error instanceof BoardError && error.status === 404) return Response.json({ error: 'not found' }, { status: 404 })
    throw error
  }
}
