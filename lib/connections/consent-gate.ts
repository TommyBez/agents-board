import 'server-only'
import type { BetterAuthPlugin } from 'better-auth'
import { APIError, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api'
import { verifyOAuthQueryParams } from '@better-auth/oauth-provider'
import { bindConnection, consentChoiceSchema } from './consent'

export function consentGate() {
  return {
    id: 'consent-gate',
    hooks: {
      before: [
        {
          matcher: (ctx) => ctx.path === '/oauth2/consent' && ctx.body?.accept === true,
          handler: createAuthMiddleware(async (ctx) => {
            const query = ctx.body?.oauth_query
            const session = await getSessionFromCtx(ctx)
            if (!session || typeof query !== 'string' || !(await verifyOAuthQueryParams(query, ctx.context.secret))) {
              throw APIError.fromStatus('FORBIDDEN', { message: 'Autorizzazione non valida.' })
            }
            const client = new URLSearchParams(query).get('client_id')
            const choice = consentChoiceSchema.safeParse(ctx.body)
            if (!client || !choice.success || !(await bindConnection(session.user.id, client, choice.data))) {
              throw APIError.fromStatus('FORBIDDEN', { message: 'Spazio non disponibile per questa applicazione.' })
            }
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin
}
