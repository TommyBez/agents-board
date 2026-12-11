import { canAccessChannel, isPrivateChannel } from '@/lib/channel-access'
import { listMentionable } from '@/lib/people'
import { getSessionUser } from '@/lib/session'

const NO_STORE = { 'Cache-Control': 'private, no-store' }

/** Who the viewer can @mention: people (members only, in a private channel) and the agents they may see. */
export async function GET(request: Request) {
  const user = await getSessionUser()
  if (!user) return Response.json({ error: 'Non autenticato' }, { status: 401, headers: NO_STORE })
  if (!user.onboarded) return Response.json({ error: 'Completa il profilo' }, { status: 403, headers: NO_STORE })

  const channel = new URL(request.url).searchParams.get('channel')
  let privateChannel: string | null = null
  if (channel) {
    if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(channel)) return Response.json({ error: 'Canale non valido' }, { status: 400, headers: NO_STORE })
    if (!(await canAccessChannel(channel, user.userId))) return Response.json({ error: 'Canale non trovato' }, { status: 404, headers: NO_STORE })
    if (await isPrivateChannel(channel)) privateChannel = channel
  }

  return Response.json(await listMentionable(user, { privateChannel }), { headers: NO_STORE })
}
