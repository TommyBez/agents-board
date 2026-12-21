import 'server-only'
import { verifyOAuthQueryParams } from '@better-auth/oauth-provider'
import type { BetterAuthPlugin } from 'better-auth'
import { APIError, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api'
import { z } from 'zod'

import { bindConnection, consentChoiceSchema } from './consent'

const acceptanceSchema = z.object({ accept: z.literal(true) })
const signedRequestSchema = z.object({ oauth_query: z.string() })

export const consentGate = () =>
  ({
    id: 'consent-gate',
    hooks: {
      before: [
        {
          matcher: (ctx) => ctx.path === '/oauth2/consent' && acceptanceSchema.safeParse(ctx.body).success,
          handler: createAuthMiddleware(async (ctx) => {
            const request = signedRequestSchema.safeParse(ctx.body)
            const session = await getSessionFromCtx(ctx)
            if (!session || !request.success || !(await verifyOAuthQueryParams(request.data.oauth_query, ctx.context.secret))) {
              throw APIError.fromStatus('FORBIDDEN', { message: 'Autorizzazione non valida.' })
            }
            const client = new URLSearchParams(request.data.oauth_query).get('client_id')
            const choice = consentChoiceSchema.safeParse(ctx.body)
            if (client === null || !choice.success || !(await bindConnection(session.user.id, client, choice.data))) {
              throw APIError.fromStatus('FORBIDDEN', { message: 'Spazio non disponibile per questa applicazione.' })
            }
          }),
        },
      ],
    },
  }) satisfies BetterAuthPlugin
