import 'server-only'
import type { BetterAuthPlugin } from 'better-auth'
import { APIError, createAuthMiddleware } from 'better-auth/api'

import { db } from '@/lib/db'
import { emailConfigured } from '@/lib/email'

import { ACCOUNT_SUSPENDED, EMAIL_UNAVAILABLE, INVITE_REQUIRED, isValidEmail, normalizeEmail } from './credentials'
import { invitationKind, isInvitationToken } from './invitation-token'
import { isInvited } from './invitations'
import { accountByEmail, readAccount } from './membership'
import { rateLimited } from './rate-limit'
import { acceptWorkspaceInvitation } from './workspace-invitations'

const SEND_CODE = '/email-otp/send-verification-otp'
const SIGN_IN = '/sign-in/email-otp'

const inviteTokenOf = (body: unknown): string | null => {
  const token = (body as { inviteToken?: unknown } | undefined)?.inviteToken
  return isInvitationToken(token) ? token : null
}

const inviteRequired = () => APIError.from('BAD_REQUEST', INVITE_REQUIRED)

const mayReceiveCode = async (email: string, token: string | null) => {
  if (token) {
    return await isInvited(token, email)
  }
  const account = await accountByEmail(db, email)
  return Boolean(account && !account.suspended)
}

const requireInvitation = async (account: { email: string }, body: unknown) => {
  const token = inviteTokenOf(body)
  if (!token || !(await isInvited(token, account.email))) {
    throw inviteRequired()
  }
}

const admit = async (userId: string, body: unknown) => {
  const account = await readAccount(userId)
  if (!account) {
    return
  }
  if (account.suspended) {
    throw APIError.from('FORBIDDEN', ACCOUNT_SUSPENDED)
  }
  const token = inviteTokenOf(body)
  if (token && invitationKind(token) === 'workspace' && !(await acceptWorkspaceInvitation(token, { userId, email: account.email }))) {
    throw inviteRequired()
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
                await requireInvitation(account, ctx?.body)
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
            const { body } = ctx
            if (body?.type !== 'sign-in' || typeof body.email !== 'string' || !isValidEmail(body.email)) {
              throw APIError.fromStatus('BAD_REQUEST', { message: 'Richiesta non valida.' })
            }
            const email = normalizeEmail(body.email)
            if (!emailConfigured()) {
              throw APIError.from('SERVICE_UNAVAILABLE', EMAIL_UNAVAILABLE)
            }
            if ((await rateLimited('verificationIp')) || (await rateLimited('verificationEmail', email))) {
              throw APIError.fromStatus('TOO_MANY_REQUESTS', { message: 'Troppi invii. Riprova tra qualche minuto.' })
            }
            const token = inviteTokenOf(body)
            if (await mayReceiveCode(email, token)) {
              return
            }
            if (token) {
              throw inviteRequired()
            }
            return await ctx.json({ success: true })
          }),
        },
        {
          matcher: (ctx) => ctx.path === SIGN_IN,
          handler: createAuthMiddleware(async (ctx) => {
            const token = inviteTokenOf(ctx.body)
            if (token && (typeof ctx.body.email !== 'string' || !(await isInvited(token, ctx.body.email)))) {
              throw inviteRequired()
            }
          }),
        },
      ],
    },
  }) satisfies BetterAuthPlugin
