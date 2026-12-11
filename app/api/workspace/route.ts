import { listActors, listChannels } from '@/lib/chat'
import { getSessionUser } from '@/lib/session'

export async function GET() {
  const user = await getSessionUser()
  if (!user) return Response.json({ error: 'Non autenticato' }, { status: 401 })
  if (!user.onboarded || !user.handle) return Response.json({ error: 'Completa il profilo' }, { status: 403 })
  const [channels, actors] = await Promise.all([listChannels(user.userId), listActors(user)])
  return Response.json({ channels, actors })
}
