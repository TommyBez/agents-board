import { defineChannel, POST } from 'eve/channels'
import { routeAuth } from 'eve/channels/auth'
import { DISPATCH_PATH, type Nudge } from '../../lib/dev-agent/nudge'
import { deliver } from '../lib/handoff'
import { appOnly } from '../lib/route-auth'

export default defineChannel({
  routes: [
    POST(DISPATCH_PATH, async (request, { to, waitUntil }) => {
      const caller = await routeAuth(request, appOnly)
      if (caller instanceof Response) return caller

      const { id } = (await request.json()) as Nudge
      const result = await deliver(to, waitUntil, id)
      const status = result.status === 'started' ? 202 : result.status === 'skipped' ? 200 : 503
      return Response.json({ ok: result.status !== 'unavailable', ...result }, { status })
    }),
  ],
})
