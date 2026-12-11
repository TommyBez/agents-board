import { defineChannel, POST } from 'eve/channels'
import { routeAuth } from 'eve/channels/auth'
import { handOff, parseDispatch } from '../lib/handoff'
import { appOnly } from '../lib/route-auth'

const MAX_BODY = 1_024

// The app's server tells the agent "the admin wrote message X" or "task Y is ready". The route
// re-reads X or Y from the board and hands off only what the administrator wrote (lib/handoff.ts).
export default defineChannel({
  routes: [
    POST('/eve/v1/bacheca/dispatch', async (request, { to, waitUntil }) => {
      const caller = await routeAuth(request, appOnly)
      if (caller instanceof Response) return caller

      const raw = await request.text()
      if (raw.length > MAX_BODY) return Response.json({ ok: false, error: 'Richiesta troppo grande.' }, { status: 413 })
      let body: unknown
      try {
        body = JSON.parse(raw)
      } catch {
        body = null
      }
      const dispatch = parseDispatch(body)
      if (!dispatch) return Response.json({ ok: false, error: 'Richiesta non valida.' }, { status: 400 })

      const result = await handOff(to, waitUntil, dispatch)
      const status = result.status === 'started' ? 202 : result.status === 'skipped' ? 200 : 503
      return Response.json({ ok: result.status !== 'unavailable', ...result }, { status })
    }),
  ],
})
