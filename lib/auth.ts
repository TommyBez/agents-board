import { betterAuth } from 'better-auth'
import { APIError, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api'
import { emailOTP, jwt, organization } from 'better-auth/plugins'
import { mcp } from '@better-auth/mcp'
import { verifyOAuthQueryParams } from '@better-auth/oauth-provider'
import { cimd } from '@better-auth/cimd'
import { fetchClientMetadataResource } from '@better-auth/cimd/node'
import { eq } from 'drizzle-orm'
import { runAfterResponse } from '@/lib/after-response'
import { db, pool } from '@/lib/db'
import { user } from '@/lib/db/schema'
import { APP_URL, isDevServer, trustedOrigins } from '@/lib/app-url'
import { ACCOUNT_SUSPENDED, SIGN_IN_CODE } from '@/lib/accounts/credentials'
import { readAccount } from '@/lib/accounts/membership'
import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import { inviteGate } from '@/lib/invites'
import { sendEmail, signInEmail } from '@/lib/email'
import { MCP_RESOURCE_URL } from '@/lib/mcp/resource'
import { DEFAULT_CLIENT_SCOPES, OAUTH_SCOPES } from '@/lib/mcp/scopes'

import { bindConnection } from '@/lib/spaces/access'

const spaces = organization({ allowUserToCreateOrganization: false, requireEmailVerificationOnInvitation: true })

export const auth = betterAuth({
  database: pool,
  baseURL: APP_URL,
  disabledPaths: [
    ...Object.values(spaces.endpoints).map((endpoint) => endpoint.path),
    '/token',
    '/sign-in/email',
    '/sign-up/email',
    '/verify-email',
    '/verify-password',
    '/set-password',
    '/send-verification-email',
    '/email-otp/check-verification-otp',
    '/email-otp/verify-email',
    '/email-otp/request-password-reset',
    '/email-otp/reset-password',
    '/forget-password/email-otp',
    '/email-otp/request-email-change',
    '/email-otp/change-email',
    '/update-user',
    '/change-email',
    '/change-password',
    '/delete-user',
    '/delete-user/callback',
    '/request-password-reset',
    '/reset-password',
    '/update-session',
    '/revoke-session',
    '/revoke-sessions',
    '/revoke-other-sessions',
    '/link-social',
    '/unlink-account',
    '/refresh-token',
    '/get-access-token',
    '/oauth2/update-consent',
    '/oauth2/delete-consent',
    '/oauth2/create-client',
    '/oauth2/update-client',
    '/oauth2/delete-client',
    '/oauth2/client/rotate-secret',
    '/oauth2/client/rotate-keys',
  ],
  trustedOrigins: trustedOrigins(),
  session: {
    expiresIn: 60 * 60 * 24 * 7,
    updateAge: 60 * 60 * 24,
  },
  databaseHooks: {
    session: {
      create: {
        before: async (session) => {
          if ((await readAccount(session.userId))?.suspended) {
            throw APIError.from('FORBIDDEN', ACCOUNT_SUSPENDED)
          }
        },
      },
    },
  },
  plugins: [
    inviteGate(),
    spaces,
    emailOTP({
      otpLength: SIGN_IN_CODE.length,
      expiresIn: SIGN_IN_CODE.expiresInSeconds,
      allowedAttempts: SIGN_IN_CODE.attempts,
      storeOTP: 'encrypted',
      resendStrategy: 'rotate',
      async sendVerificationOTP({ email, otp, type }) {
        if (type !== 'sign-in') throw new Error('Unsupported OTP purpose')
        await sendEmail(signInEmail(email, otp))
      },
    }),
    jwt({ disableSettingJwtHeader: true }),
    mcp({
      resource: MCP_RESOURCE_URL,
      loginPage: ACCOUNT_PATHS.signIn,
      consentPage: ACCOUNT_PATHS.consent,
      signup: {
        page: ACCOUNT_PATHS.onboarding,
        shouldRedirect: async ({ user }) => !(await readAccount(user.id))?.profile,
      },
      scopes: OAUTH_SCOPES,
      allowDynamicClientRegistration: true,
      allowUnauthenticatedClientRegistration: true,
      clientRegistrationDefaultApplicationType: 'infer',
      clientRegistrationDefaultScopes: DEFAULT_CLIENT_SCOPES,
    }),
    cimd({ fetchClientMetadataResource, metadataProfile: 'mcp-2026-07-28' }),
    {
      id: 'space-consent',
      hooks: {
        before: [
          {
            matcher: (ctx) => ctx.path === '/oauth2/consent' && ctx.body?.accept === true,
            handler: createAuthMiddleware(async (ctx) => {
              const query = ctx.body?.oauth_query
              const session = await getSessionFromCtx(ctx)
              if (!session?.user.emailVerified || typeof query !== 'string' || !(await verifyOAuthQueryParams(query, ctx.context.secret))) {
                throw APIError.fromStatus('FORBIDDEN', { message: 'Autorizzazione non valida.' })
              }
              const client = new URLSearchParams(query).get('client_id')
              const { spaceId, purpose } = ctx.body
              if (
                !client ||
                typeof spaceId !== 'string' ||
                typeof purpose !== 'string' ||
                !(await bindConnection(pool, session.user.id, client, spaceId, purpose))
              ) {
                throw APIError.fromStatus('FORBIDDEN', { message: 'Spazio non disponibile per questa applicazione.' })
              }
            }),
          },
        ],
      },
    },
  ],
  advanced: {
    backgroundTasks: { handler: runAfterResponse },
    ...(isDevServer()
      ? {
          defaultCookieAttributes: {
            sameSite: 'none' as const,
            secure: true,
          },
        }
      : {}),
  },
})

export type PageParams = Record<string, string | string[] | undefined>
type Authorization = { state: 'absent' | 'invalid'; query: null } | { state: 'valid'; query: string }

export async function readAuthorization(page: string | PageParams): Promise<Authorization> {
  const entries = typeof page === 'string' ? page : Object.entries(page).flatMap(([key, values]) => [values ?? []].flat().map((value) => [key, value]))
  const params = new URLSearchParams(entries)
  params.delete('error')
  if (!params.has('sig')) return { state: 'absent', query: null }
  const query = params.toString()
  const valid = await verifyOAuthQueryParams(query, (await auth.$context).secret)
  return valid ? { state: 'valid', query } : { state: 'invalid', query: null }
}

export async function setSuspended(userId: string, suspended: boolean): Promise<void> {
  const now = new Date()
  await db.update(user).set({ suspendedAt: suspended ? now : null, updatedAt: now }).where(eq(user.id, userId))
  if (suspended) await (await auth.$context).internalAdapter.deleteUserSessions(userId)
}
