import { betterAuth } from 'better-auth'
import { APIError, createAuthMiddleware, isAPIError } from 'better-auth/api'
import { admin, jwt } from 'better-auth/plugins'
import { mcp } from '@better-auth/mcp'
import { verifyOAuthQueryParams } from '@better-auth/oauth-provider'
import { cimd } from '@better-auth/cimd'
import { fetchClientMetadataResource } from '@better-auth/cimd/node'
import { runAfterResponse } from '@/lib/after-response'
import { pool } from '@/lib/db'
import { APP_URL, trustedOrigins } from '@/lib/app-url'
import { isAdminEmail } from '@/lib/admin'
import { PASSWORD_LIMITS } from '@/lib/accounts/forms'
import { profileDetails, readProfile } from '@/lib/accounts/membership'
import { signedOAuthQuery, type AuthorizationParams } from '@/lib/accounts/oauth-query'
import { claimInvite, consumeInvite, isInviteToken, isUsableInviteFor, releaseInviteClaim } from '@/lib/invites'
import { DEFAULT_CLIENT_SCOPES, MCP_CONSENT_PAGE, MCP_LOGIN_PAGE, MCP_RESOURCE_URL, OAUTH_SCOPES } from '@/lib/mcp/config'

function inviteTokenOf(body: unknown): string | null {
  const token = (body as { inviteToken?: unknown } | undefined)?.inviteToken
  return isInviteToken(token) ? token : null
}

const INVITE_REQUIRED = { code: 'INVITE_REQUIRED', message: 'Serve un invito valido per questo indirizzo email.' }

// The precheck can succeed for two concurrent signups. Only the request that won the
// database claim may release it on rollback. Better Auth scopes this context to one request.
const inviteClaims = new WeakMap<object, string>()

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
    // Native mutations the app never calls over HTTP. Suspension goes through changeMemberAccess
    // (auth.api, which disabledPaths doesn't touch) so agent access is revoked with it; roles and
    // emails never change, so the administrator stays the verified ADMIN_EMAIL account.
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
  databaseHooks: {
    user: {
      create: {
        // A 403 here makes Better Auth answer with a fake success. An invalid invite needs a 400.
        before: async (user, ctx) => {
          const token = inviteTokenOf(ctx?.body)
          if (!ctx || !token || !(await claimInvite(token, user.email))) throw APIError.from('BAD_REQUEST', INVITE_REQUIRED)
          inviteClaims.set(ctx.context, token)
          return { data: { role: isAdminEmail(user.email) ? 'admin' : 'user' } }
        },
        after: async (user, ctx) => {
          const token = ctx && inviteClaims.get(ctx.context)
          if (token) await consumeInvite(token, user.id)
        },
      },
    },
  },
  hooks: {
    // Sign-up answers the same for an existing and an unknown address only if the invite is checked
    // first: Better Auth looks for a duplicate before any database hook runs.
    before: createAuthMiddleware(async (ctx) => {
      if (ctx.path !== '/sign-up/email') return
      const token = inviteTokenOf(ctx.body)
      const email = (ctx.body as { email?: unknown } | undefined)?.email
      if (!token || typeof email !== 'string' || !(await isUsableInviteFor(token, email))) {
        throw APIError.from('BAD_REQUEST', INVITE_REQUIRED)
      }
    }),
    // Invite claims use a separate connection and survive a Better Auth transaction rollback.
    after: createAuthMiddleware(async (ctx) => {
      if (ctx.path !== '/sign-up/email' || !isAPIError(ctx.context.returned)) return
      const token = inviteClaims.get(ctx.context)
      if (token) await releaseInviteClaim(token)
    }),
  },
  trustedOrigins: trustedOrigins(),
  session: {
    expiresIn: 60 * 60 * 24 * 7,
    updateAge: 60 * 60 * 24,
  },
  plugins: [
    admin({ defaultRole: 'user', adminRoles: ['admin'] }),
    jwt({ disableSettingJwtHeader: true }),
    mcp({
      resource: MCP_RESOURCE_URL,
      loginPage: MCP_LOGIN_PAGE,
      consentPage: MCP_CONSENT_PAGE,
      signup: {
        page: '/onboarding',
        shouldRedirect: async ({ user }) => !profileDetails(await readProfile(user.id)).onboarded,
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
    ...(process.env.NODE_ENV === 'development'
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
