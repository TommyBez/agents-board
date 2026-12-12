import { betterAuth } from 'better-auth'
import { admin, jwt } from 'better-auth/plugins'
import { mcp } from '@better-auth/mcp'
import { verifyOAuthQueryParams } from '@better-auth/oauth-provider'
import { cimd } from '@better-auth/cimd'
import { fetchClientMetadataResource } from '@better-auth/cimd/node'
import { runAfterResponse } from '@/lib/after-response'
import { pool } from '@/lib/db'
import { APP_URL, isDevServer, trustedOrigins } from '@/lib/app-url'
import { PASSWORD_LIMITS } from '@/lib/accounts/credentials'
import { readAccount } from '@/lib/accounts/membership'
import { signedOAuthQuery, type AuthorizationParams } from '@/lib/accounts/oauth-query'
import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import { inviteGate } from '@/lib/invites'
import { MCP_RESOURCE_URL } from '@/lib/mcp/resource'
import { DEFAULT_CLIENT_SCOPES, OAUTH_SCOPES } from '@/lib/mcp/scopes'

export const auth = betterAuth({
  database: pool,
  baseURL: APP_URL,
  disabledPaths: [
    // The JWT plugin's session-token route would share the OAuth signing key; MCP clients never need it.
    '/token',
    // Public "resend" endpoint: anyone could mail links to any unverified address, and its errors
    // tell which addresses exist. resendVerificationLink first checks the password.
    '/send-verification-email',
    // Every account starts from a link mailed to its address; the admin plugin's direct creation would skip that.
    '/admin/create-user',
    // The admin plugin authorizes its routes by the role column, which grants nothing here: the
    // administrator is the verified ADMIN_EMAIL account (isAdministrator). The plugin only keeps
    // suspended accounts from signing in; suspension goes through setSuspended.
    '/admin/list-users',
    '/admin/get-user',
    '/admin/list-user-sessions',
    '/admin/has-permission',
    '/admin/ban-user',
    '/admin/unban-user',
    '/admin/set-role',
    '/admin/update-user',
    '/admin/set-user-password',
    '/admin/remove-user',
    '/admin/impersonate-user',
    '/admin/stop-impersonating',
    '/admin/revoke-user-session',
    '/admin/revoke-user-sessions',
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
    // Consents and clients change only through the consent form and the app's own actions, which also
    // cancel the schedules of an agent that loses access (lib/mcp/revocation.ts).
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
  // Better Auth sends no verification email itself (it would swallow a failed send): the sign-up and
  // sign-in forms ask resendVerificationLink, which reports the outcome.
  emailVerification: {
    autoSignInAfterVerification: true,
  },
  trustedOrigins: trustedOrigins(),
  session: {
    expiresIn: 60 * 60 * 24 * 7,
    updateAge: 60 * 60 * 24,
  },
  plugins: [
    inviteGate(),
    admin(),
    jwt({ disableSettingJwtHeader: true }),
    mcp({
      resource: MCP_RESOURCE_URL,
      loginPage: ACCOUNT_PATHS.signIn,
      consentPage: ACCOUNT_PATHS.consent,
      signup: {
        page: ACCOUNT_PATHS.onboarding,
        shouldRedirect: async ({ user }) => !(await readAccount(user.id))?.profile?.onboardedAt,
      },
      scopes: OAUTH_SCOPES,
      // CIMD is the MCP default; dynamic registration stays on for clients that only speak RFC 7591.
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
          // Required by the cross-site v0 preview iframe. Without these
          // attributes, login succeeds but the next request appears signed out.
          defaultCookieAttributes: {
            sameSite: 'none' as const,
            secure: true,
          },
        }
      : {}),
  },
})

type Authorization = { state: 'absent' | 'invalid'; query: null } | { state: 'valid'; query: string }

export async function readAuthorization(params: string | AuthorizationParams): Promise<Authorization> {
  const query = signedOAuthQuery(params)
  if (!query) return { state: 'absent', query: null }
  const valid = await verifyOAuthQueryParams(query, (await auth.$context).secret)
  return valid ? { state: 'valid', query } : { state: 'invalid', query: null }
}

// Better Auth's own ban routes are authorized by the role column. The caller checks isAdministrator.
export async function setSuspended(userId: string, suspended: boolean): Promise<void> {
  const { internalAdapter } = await auth.$context
  if (!suspended) {
    await internalAdapter.updateUser(userId, { banned: false, banReason: null, banExpires: null, updatedAt: new Date() })
    return
  }
  await internalAdapter.updateUser(userId, { banned: true, banReason: 'Sospeso dall’amministratore', banExpires: null, updatedAt: new Date() })
  await internalAdapter.deleteUserSessions(userId)
}
