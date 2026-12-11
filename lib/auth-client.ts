'use client'

import { createAuthClient } from 'better-auth/react'
import { oauthProviderClient } from '@better-auth/oauth-provider/client'

// The provider adds the signed page query to sign-in, onboarding and consent requests and follows redirects.
export const authClient = createAuthClient({
  plugins: [oauthProviderClient()],
})

export const { signIn, signUp, signOut } = authClient
