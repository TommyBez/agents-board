import { normalizeHandle } from '@/lib/accounts/handles'
import { handleIssue } from '@/lib/accounts/membership'
import { getSessionUser } from '@/lib/session'

const HEADERS = { 'Cache-Control': 'private, no-store' }

export const GET = async (request: Request) => {
  if (!(await getSessionUser())) {
    return new Response(null, { status: 401, headers: HEADERS })
  }
  const handle = normalizeHandle(new URL(request.url).searchParams.get('handle') ?? '')
  return Response.json({ issue: await handleIssue(handle) }, { headers: HEADERS })
}
