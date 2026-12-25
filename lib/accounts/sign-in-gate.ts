import 'server-only'
import type { BetterAuthPlugin } from 'better-auth'
import { APIError, createAuthMiddleware } from 'better-auth/api'
import { z } from 'zod'

import { db } from '@/lib/db'
import { emailConfigured } from '@/lib/email'

import { ACCOUNT_SUSPENDED, EMAIL_UNAVAILABLE, INVITE_REQUIRED, isValidEmail, normalizeEmail } from './credentials'
import { isSpaceToken } from './invitation-token'
import { isInvited } from './invitations'
import { accountByEmail, readAccount } from './membership'
import { rateLimited } from './rate-limit'
import { acceptWorkspaceInvitation } from './workspace-invitations'

const SEND_CODE = '/email-otp/send-verification-otp'
const SIGN_IN = '/sign-in/email-otp'

const codeRequest = z.object({ type: z.literal('sign-in'), email: z.string().refine(isValidEmail) })
const invitedRequest = z.object({ inviteToken: z.string().min(1).max(128), email: z.string().catch('') })

const inviteTokenOf = (body: unknown) => invitedRequest.safeParse(body).data?.inviteToken

const requireInvitation = async (token: string | undefined, email: string) => {
  if (token === undefined || !(await isInvited(token, email))) {
    throw APIError.from('BAD_REQUEST', INVITE_REQUIRED)
  }
}

const admit = async (userId: string, body: unknown) => {
  const account = await readAccount(userId)
  if (account?.suspended === true) {
    throw APIError.from('FORBIDDEN', ACCOUNT_SUSPENDED)
  }
  const token = inviteTokenOf(body)
  if (account && token !== undefined && !isSpaceToken(token) && !(await acceptWorkspaceInvitation(token, account))) {
    throw APIError.from('BAD_REQUEST', INVITE_REQUIRED)
  }
}

export const signInGate = () =>
  ({
    id: 'sign-in-gate',
    init: () => ({
      options: {
        databaseHooks: {
          user: {
            create: {
              before: async (account: { email: string }, ctx) => {
                await requireInvitation(inviteTokenOf(ctx?.body), account.email)
              },
            },
          },
          session: {
            create: {
              before: async (session: { userId: string }, ctx) => {
                await admit(session.userId, ctx?.body)
              },
            },
          },
        },
      },
    }),
    hooks: {
      before: [
        {
          matcher: (ctx) => ctx.path === SEND_CODE,
          handler: createAuthMiddleware(async (ctx) => {
            const { success, data } = codeRequest.safeParse(ctx.body)
            if (!success) {
              throw APIError.fromStatus('BAD_REQUEST', { message: 'Richiesta non valida.' })
            }
            const email = normalizeEmail(data.email)
            if (!emailConfigured()) {
              throw APIError.from('SERVICE_UNAVAILABLE', EMAIL_UNAVAILABLE)
            }
            if ((await rateLimited('verificationIp')) || (await rateLimited('verificationEmail', email))) {
              throw APIError.fromStatus('TOO_MANY_REQUESTS', { message: 'Troppi invii. Riprova tra qualche minuto.' })
            }
            const token = inviteTokenOf(ctx.body)
            if (token !== undefined) {
              await requireInvitation(token, email)
              return null
            }
            const account = await accountByEmail(db, email)
            return account?.suspended === false ? null : await ctx.json({ success: true })
          }),
        },
        {
          matcher: (ctx) => ctx.path === SIGN_IN,
          handler: createAuthMiddleware(async (ctx) => {
            const { data } = invitedRequest.safeParse(ctx.body)
            if (data) {
              await requireInvitation(data.inviteToken, data.email)
            }
          }),
        },
      ],
    },
  }) satisfies BetterAuthPlugin
