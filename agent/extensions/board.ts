import board from '@eve/board'
import { adminFacts } from '../lib/facts'
import { DEV_PROFILE, isAdminCaller } from '../lib/identity'

// The agent writes on the app's own board as "dev": on Vercel through the deployment's OIDC token,
// locally through BOARD_URL (`npx @vercel/board serve`, shared with the app).
export default board({
  profile: DEV_PROFILE,
  // Claiming a task needs read + label; post and react for replies and the thinking indicator.
  can: ['read', 'post', 'react', 'label'],
  // Watches (create, update, list, remove) and claims/check-ins: the administrator only.
  authorize: async ({ auth }) => isAdminCaller(auth, await adminFacts()),
  authorizeClaim: async ({ auth }) => isAdminCaller(auth, await adminFacts()),
})
