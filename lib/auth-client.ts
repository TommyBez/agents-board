'use client'

import { createAuthClient } from 'better-auth/react'
import { adminClient } from 'better-auth/client/plugins'
import { oauthProviderClient } from '@better-auth/oauth-provider/client'

// oauthProviderClient carries the signed OAuth query from /sign-in and /consent back to the
// authorization server, so signing in during an MCP authorization continues that flow.
export const authClient = createAuthClient({
  plugins: [adminClient(), oauthProviderClient()],
})

export const { signIn, signUp, signOut } = authClient
