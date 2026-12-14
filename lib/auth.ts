import { betterAuth } from 'better-auth'
import { APIError } from 'better-auth/api'
import { jwt } from 'better-auth/plugins'
import { mcp } from '@better-auth/mcp'
import { verifyOAuthQueryParams } from '@better-auth/oauth-provider'
import { cimd } from '@better-auth/cimd'
import { fetchClientMetadataResource } from '@better-auth/cimd/node'
import { eq } from 'drizzle-orm'
import { runAfterResponse } from '@/lib/after-response'
import { db, pool } from '@/lib/db'
import { user } from '@/lib/db/schema'
import { APP_URL, isDevServer, trustedOrigins } from '@/lib/app-url'
import { ACCOUNT_SUSPENDED, PASSWORD_LIMITS } from '@/lib/accounts/credentials'
import { readAccount } from '@/lib/accounts/membership'
import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import { inviteGate } from '@/lib/invites'
import { MCP_RESOURCE_URL } from '@/lib/mcp/resource'
import { DEFAULT_CLIENT_SCOPES, OAUTH_SCOPES } from '@/lib/mcp/scopes'

export const auth = betterAuth({
  database: pool,
  baseURL: APP_URL,
  disabledPaths: [
    '/token',
    '/send-verification-email',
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
  emailAndPassword: {
    enabled: true,
    requireEmailVerification: true,
    minPasswordLength: PASSWORD_LIMITS.minLength,
    maxPasswordLength: PASSWORD_LIMITS.maxLength,
  },
  emailVerification: {
    autoSignInAfterVerification: true,
  },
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
