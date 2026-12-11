import { betterAuth } from 'better-auth'
import { APIError } from 'better-auth/api'
import { admin, jwt } from 'better-auth/plugins'
import { mcp } from '@better-auth/mcp'
import { cimd } from '@better-auth/cimd'
import { fetchClientMetadataResource } from '@better-auth/cimd/node'
import { pool } from '@/lib/db'
import { APP_URL } from '@/lib/app-url'
import { isAdminEmail } from '@/lib/admin'
import { sendEmail, verificationEmail } from '@/lib/email'
import { claimInvite, consumeInvite } from '@/lib/invites'
import { DEFAULT_CLIENT_SCOPES, MCP_CONSENT_PAGE, MCP_LOGIN_PAGE, MCP_RESOURCE_URL, OAUTH_SCOPES } from '@/lib/mcp/config'

function inviteTokenOf(body: unknown): string | null {
  const token = (body as { inviteToken?: unknown } | undefined)?.inviteToken
  return typeof token === 'string' && token.length > 0 ? token : null
}

export const auth = betterAuth({
  database: pool,
  baseURL: APP_URL,
  // The JWT plugin's session-token route would share the OAuth signing key; MCP clients never need it.
  disabledPaths: ['/token'],
  emailAndPassword: {
    enabled: true,
    requireEmailVerification: true,
  },
  emailVerification: {
    sendOnSignUp: true,
    sendOnSignIn: true,
    autoSignInAfterVerification: true,
    // Not awaited, so response time does not reveal whether an address exists.
    sendVerificationEmail: async ({ user, url }) => {
      void sendEmail(verificationEmail(user.email, url)).catch((error) => console.error('[bacheca] verification email failed:', error))
    },
  },
  databaseHooks: {
    user: {
      create: {
        // Only the admin email, or the exact email of a valid unused invite, can create an account.
        // Errors must be 400s: a 403 here makes sign-up answer with a fake success.
        before: async (user, ctx) => {
          if (isAdminEmail(user.email)) return { data: { role: 'admin' } }
          if (ctx?.path === '/admin/create-user') return { data: { role: 'user' } }
          const token = inviteTokenOf(ctx?.body)
          const inviteId = token ? await claimInvite(token, user.email) : null
          if (!inviteId) {
            throw APIError.from('BAD_REQUEST', { code: 'INVITE_REQUIRED', message: 'Serve un invito valido per questo indirizzo email.' })
          }
          return { data: { role: 'user' } }
        },
        after: async (user, ctx) => {
          const token = inviteTokenOf(ctx?.body)
          if (token) await consumeInvite(token, user.id)
        },
      },
    },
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
      scopes: OAUTH_SCOPES,
      // CIMD is the MCP default; dynamic registration stays on for clients that only speak RFC 7591.
      allowDynamicClientRegistration: true,
      allowUnauthenticatedClientRegistration: true,
      clientRegistrationDefaultApplicationType: 'infer',
      clientRegistrationDefaultScopes: DEFAULT_CLIENT_SCOPES,
    }),
    cimd({ fetchClientMetadataResource, metadataProfile: 'mcp-2026-07-28' }),
  ],
  ...(process.env.NODE_ENV === 'development'
    ? {
        advanced: {
          // Required by the cross-site v0 preview iframe. Without these
          // attributes, login succeeds but the next request appears signed out.
          defaultCookieAttributes: {
            sameSite: 'none' as const,
            secure: true,
          },
        },
      }
    : {}),
})

export type Auth = typeof auth
