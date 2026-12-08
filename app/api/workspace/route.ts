import { listActors, listChannels } from '@/lib/chat'
import { getSessionUser } from '@/lib/session'

export async function GET() {
  if (!(await getSessionUser())) return Response.json({ error: 'Non autenticato' }, { status: 401 })
  const [channels, actors] = await Promise.all([listChannels(), listActors()])
  return Response.json({ channels, actors })
}
