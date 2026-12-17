import { betterAuth } from 'better-auth'
import { emailOTP, jwt, organization } from 'better-auth/plugins'
import { mcp } from '@better-auth/mcp'
import { cimd } from '@better-auth/cimd'
import { fetchClientMetadataResource } from '@better-auth/cimd/node'
import { SIGN_IN_CODE } from '@/lib/accounts/credentials'
import { signInEmail } from '@/lib/accounts/emails'
import { readAccount } from '@/lib/accounts/membership'
import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import { signInGate } from '@/lib/accounts/sign-in-gate'
import { runAfterResponse } from '@/lib/after-response'
import { APP_URL, isDevServer, trustedOrigins } from '@/lib/app-url'
import { consentGate } from '@/lib/connections/consent-gate'
import { MCP_RESOURCE_URL } from '@/lib/connections/resource'
import { DEFAULT_CLIENT_SCOPES, OAUTH_SCOPES } from '@/lib/connections/scopes'
import { pool } from '@/lib/db'
import { sendEmail } from '@/lib/email'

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
  plugins: [
    signInGate(),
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
        shouldRedirect: async ({ user }) => !(await readAccount(user.id))?.member.onboarded,
      },
      scopes: OAUTH_SCOPES,
      allowDynamicClientRegistration: true,
      allowUnauthenticatedClientRegistration: true,
      clientRegistrationDefaultApplicationType: 'infer',
      clientRegistrationDefaultScopes: DEFAULT_CLIENT_SCOPES,
    }),
    cimd({ fetchClientMetadataResource, metadataProfile: 'mcp-2026-07-28' }),
    consentGate(),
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
