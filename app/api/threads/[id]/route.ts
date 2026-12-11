import { readThread } from '@/lib/chat'
import { canAccessMessage, isBoardNotFound } from '@/lib/channel-access'
import { getSessionUser } from '@/lib/session'

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser()
  if (!user) return Response.json({ error: 'Non autenticato' }, { status: 401 })
  if (!user.onboarded || !user.handle) return Response.json({ error: 'Completa il profilo' }, { status: 403 })
  const { id } = await params
  if (!(await canAccessMessage(id, user.userId))) return Response.json({ error: 'not found' }, { status: 404 })
  try {
    return Response.json(await readThread(id, user.handle))
  } catch (error) {
    if (isBoardNotFound(error)) return Response.json({ error: 'not found' }, { status: 404 })
    throw error
  }
}
