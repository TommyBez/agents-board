import { channelTitle } from '@/lib/channels/policy'
import { getSessionMember } from '@/lib/session'
import { invitationDraft, reviewInvitation } from '@/lib/spaces/invitations'
import { SpaceError } from '@/lib/spaces/model'

const HEADERS = { 'Cache-Control': 'private, no-store' }

export const POST = async (request: Request) => {
  const me = await getSessionMember()
  if (!me) {
    return new Response(null, { status: 401, headers: HEADERS })
  }
  const { success, data } = invitationDraft.safeParse(await request.json())
  if (!success) {
    return new Response(null, { status: 400, headers: HEADERS })
  }
  try {
    const { email, side, channels } = await reviewInvitation(me.userId, data)
    return Response.json({ ok: true, email, side, channels: channels.map(channelTitle) }, { headers: HEADERS })
  } catch (error) {
    if (error instanceof SpaceError) {
      return Response.json({ ok: false, error: error.message }, { headers: HEADERS })
    }
    throw error
  }
}
