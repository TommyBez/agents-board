import { betterAuth } from 'better-auth'
import { APIError, createAuthMiddleware, isAPIError } from 'better-auth/api'
import { admin, jwt } from 'better-auth/plugins'
import { mcp } from '@better-auth/mcp'
import { cimd } from '@better-auth/cimd'
import { fetchClientMetadataResource } from '@better-auth/cimd/node'
import { after } from 'next/server'
import { pool } from '@/lib/db'
import { APP_URL } from '@/lib/app-url'
import { isAdminEmail } from '@/lib/admin'
import { isCompleteProfile } from '@/lib/board-actors'
import { claimInvite, consumeInvite, isUsableInviteFor, releaseInviteClaim } from '@/lib/invites'
import { DEFAULT_CLIENT_SCOPES, MCP_CONSENT_PAGE, MCP_LOGIN_PAGE, MCP_RESOURCE_URL, OAUTH_SCOPES } from '@/lib/mcp/config'

function inviteTokenOf(body: unknown): string | null {
  const token = (body as { inviteToken?: unknown } | undefined)?.inviteToken
  return typeof token === 'string' && token.length > 0 ? token : null
}

const INVITE_REQUIRED = { code: 'INVITE_REQUIRED', message: 'Serve un invito valido per questo indirizzo email.' }

/**
 * Better Auth's background tasks: handed to Next's after(), which keeps the function alive until they
 * settle (waitUntil on Vercel). Outside a request (scripts) they are just left to run.
 */
function runAfterResponse(task: Promise<unknown>): void {
  try {
    after(task)
  } catch {
    void task
  }
}

/** Where a person who still has to complete the profile continues an OAuth authorization. */
export const ONBOARDING_PAGE = '/onboarding'

async function needsOnboarding(userId: string): Promise<boolean> {
  const { rows } = await pool.query<{ handle: string; firstName: string | null; lastName: string | null }>(
    'select "handle", "firstName", "lastName" from public."profile" where "userId" = $1',
    [userId],
  )
  return !isCompleteProfile(rows[0])
}

export const auth = betterAuth({
  database: pool,
  baseURL: APP_URL,
  disabledPaths: [
    // The JWT plugin's session-token route would share the OAuth signing key; MCP clients never need it.
    '/token',
    // Public "resend" endpoint: anyone could mail links to any unverified address, and its errors
    // tell which addresses exist. Links are re-sent by resendVerificationLink (app/account-actions.ts),
    // after the password was checked.
    '/send-verification-email',
    // Every account starts from a link mailed to its address; the admin plugin's direct creation would skip that.
    '/admin/create-user',
    // Native mutations the app never calls over HTTP. Suspension goes through setMemberSuspended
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
  },
  // Better Auth sends no verification email itself (it would swallow a failed send): the sign-up and
  // sign-in forms ask resendVerificationLink (app/account-actions.ts), which reports the outcome.
  emailVerification: {
    autoSignInAfterVerification: true,
  },
  databaseHooks: {
    user: {
      create: {
        // Every account, the administrator's included, comes from a valid unused invite for its exact
        // email: the link was mailed there. Errors must be 400s: a 403 here makes sign-up answer
        // with a fake success.
        before: async (user, ctx) => {
          const token = inviteTokenOf(ctx?.body)
          const inviteId = token ? await claimInvite(token, user.email) : null
          if (!inviteId) throw APIError.from('BAD_REQUEST', INVITE_REQUIRED)
          return { data: { role: isAdminEmail(user.email) ? 'admin' : 'user' } }
        },
        after: async (user, ctx) => {
          const token = inviteTokenOf(ctx?.body)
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
    // A sign-up that claimed its invite and then failed (its transaction rolled back) gives the
    // invite back, so the link still works.
    after: createAuthMiddleware(async (ctx) => {
      if (ctx.path !== '/sign-up/email' || !isAPIError(ctx.context.returned)) return
      const token = inviteTokenOf(ctx.body)
      if (token) await releaseInviteClaim(token)
    }),
  },
  trustedOrigins: [
    ...(process.env.NODE_ENV === 'development'
      ? [
          'http://localhost:3000',
          ...(process.env.V0_RUNTIME_URL ? [process.env.V0_RUNTIME_URL] : []),
          ...(process.env.V0_DEV_APP_URL ? [process.env.V0_DEV_APP_URL] : []),
          ...(process.env.V0_BUILD_URL ? [process.env.V0_BUILD_URL] : []),
          ...(process.env.V0_SANDBOX_URL ? [process.env.V0_SANDBOX_URL] : []),
        ]
      : []),
    ...(process.env.NODE_ENV === 'production'
      ? [
          ...(process.env.VERCEL_URL ? [`https://${process.env.VERCEL_URL}`] : []),
          ...(process.env.VERCEL_PROJECT_PRODUCTION_URL ? [`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`] : []),
        ]
      : []),
  ],
  session: {
    expiresIn: 60 * 60 * 24 * 7,
    updateAge: 60 * 60 * 24,
  },
  plugins: [
    admin({ defaultRole: 'user', adminRoles: ['admin'] }),
    // Signs the OAuth access tokens (JWT, verified by the MCP route) and serves /api/auth/jwks.
    jwt({ disableSettingJwtHeader: true }),
    mcp({
      resource: MCP_RESOURCE_URL,
      loginPage: MCP_LOGIN_PAGE,
      consentPage: MCP_CONSENT_PAGE,
      // Signed in but not onboarded: the authorization goes to /onboarding with its signed query,
      // and the onboarding form resumes it with oauth2.continue({ created: true }).
      signup: {
        page: ONBOARDING_PAGE,
        shouldRedirect: async ({ user }) => needsOnboarding(user.id),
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

export type Auth = typeof auth
