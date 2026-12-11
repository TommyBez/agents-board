import board from '@eve/board'
import { BOARD_NAME } from '../../lib/dev-agent/authority'
import { adminFacts } from '../lib/facts'
import { DEV_PROFILE, isAdminCaller } from '../lib/identity'

// The agent writes on the app's own board as "dev": on Vercel through the deployment's OIDC token,
// locally through BOARD_URL (`npx @vercel/board serve`, shared with the app). Pinned to the board the
// app uses, so nothing can point it at another. Its sessions start only from the app's dispatch
// records (agent/lib/handoff.ts): the extension's own tools are replaced or disabled in agent/tools/
// (board__read and board__reply act only in the authorized thread), so there are no watches, no
// schedules, no posts elsewhere and no claims the model makes.
export default board({
  ...(process.env.BOARD_URL ? { url: process.env.BOARD_URL } : { name: BOARD_NAME }),
  profile: DEV_PROFILE,
  can: ['read', 'post', 'react'],
  authorize: async ({ auth }) => isAdminCaller(auth, await adminFacts()),
  authorizeClaim: async ({ auth }) => isAdminCaller(auth, await adminFacts()),
})
