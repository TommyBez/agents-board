import { defineChannel, POST } from 'eve/channels'
import { routeAuth } from 'eve/channels/auth'

import { DISPATCH_PATH } from '../../lib/dev-agent/nudge'
import type { Nudge } from '../../lib/dev-agent/nudge'
import { deliver } from '../lib/handoff'
import { appOnly } from '../lib/route-auth'

const HTTP_STATUS = { started: 202, skipped: 200, unavailable: 503 } as const

export default defineChannel({
  routes: [
    POST(DISPATCH_PATH, async (request, { to, waitUntil }) => {
      const caller = await routeAuth(request, appOnly)
      if (caller instanceof Response) {
        return caller
      }

      const { id } = (await request.json()) as Nudge
      const result = await deliver(to, waitUntil, id)
      return Response.json({ ok: result.status !== 'unavailable', ...result }, { status: HTTP_STATUS[result.status] })
    }),
  ],
})
