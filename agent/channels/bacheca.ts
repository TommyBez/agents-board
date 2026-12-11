import { defineChannel, POST } from 'eve/channels'
import { routeAuth } from 'eve/channels/auth'
import { DISPATCH_PATH } from '../../lib/dev-agent/authority'
import { isDispatchId } from '../../lib/dev-agent/records'
import { deliver } from '../lib/handoff'
import { appOnly } from '../lib/route-auth'

const MAX_BODY = 256

// A nudge conveys no authority. The app writes a single-use dispatch after its session check.
export default defineChannel({
  routes: [
    POST(DISPATCH_PATH, async (request, { to, waitUntil }) => {
      const caller = await routeAuth(request, appOnly)
      if (caller instanceof Response) return caller

      const raw = await request.text()
      if (raw.length > MAX_BODY) return Response.json({ ok: false, error: 'Richiesta troppo grande.' }, { status: 413 })
      let id: unknown
      try {
        id = (JSON.parse(raw) as { id?: unknown } | null)?.id
      } catch {
        id = null
      }
      if (!isDispatchId(id)) return Response.json({ ok: false, error: 'Richiesta non valida.' }, { status: 400 })

      const result = await deliver(to, waitUntil, id)
      const status = result.status === 'started' ? 202 : result.status === 'skipped' ? 200 : 503
      return Response.json({ ok: result.status !== 'unavailable', ...result }, { status })
    }),
  ],
})
