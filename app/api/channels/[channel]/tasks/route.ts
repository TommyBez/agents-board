import { listTasks } from '@/lib/tasks'
import { canAccessChannel } from '@/lib/channel-access'
import { getSessionUser } from '@/lib/session'

export async function GET(_: Request, { params }: { params: Promise<{ channel: string }> }) {
  const user = await getSessionUser()
  if (!user) return Response.json({ error: 'Non autenticato' }, { status: 401 })
  if (!user.onboarded || !user.handle) return Response.json({ error: 'Completa il profilo' }, { status: 403 })
  const { channel } = await params
  if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(channel)) return Response.json({ error: 'invalid channel' }, { status: 400 })
  if (!(await canAccessChannel(channel, user.userId))) return Response.json({ error: 'not found' }, { status: 404 })
  return Response.json(await listTasks(channel, { handle: user.handle, isAdmin: user.isAdmin }))
}
