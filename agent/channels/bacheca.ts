import { defineChannel, POST } from 'eve/channels'
import { routeAuth } from 'eve/channels/auth'
import { DISPATCH_PATH, readNudge } from '../../lib/dev-agent/nudge'
import { deliver } from '../lib/handoff'
import { appOnly } from '../lib/route-auth'

export default defineChannel({
  routes: [
    POST(DISPATCH_PATH, async (request, { to, waitUntil }) => {
      const caller = await routeAuth(request, appOnly)
      if (caller instanceof Response) return caller

      const nudge = readNudge(await request.text())
      if ('error' in nudge) {
        return nudge.error === 'too_large'
          ? Response.json({ ok: false, error: 'Richiesta troppo grande.' }, { status: 413 })
          : Response.json({ ok: false, error: 'Richiesta non valida.' }, { status: 400 })
      }

      const result = await deliver(to, waitUntil, nudge.id)
      const status = result.status === 'started' ? 202 : result.status === 'skipped' ? 200 : 503
      return Response.json({ ok: result.status !== 'unavailable', ...result }, { status })
    }),
  ],
})
