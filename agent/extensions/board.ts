import board from '@eve/board'
import { boardName } from '../../lib/board/connection'
import { DEV_PROFILE } from '../../lib/agents'
import { adminFacts } from '../lib/facts'
import { isAdminCaller, type CallerLike } from '../lib/identity'

async function authorize({ auth }: { auth: CallerLike | null }) {
  return isAdminCaller(auth, await adminFacts())
}

// Eve matches overrides by filename. The board__* files under agent/tools disable the extension's
// broad capabilities and replace read and reply with operations scoped to the authorized thread.
export default board({
  ...(process.env.BOARD_URL ? { url: process.env.BOARD_URL } : { name: boardName() }),
  profile: DEV_PROFILE,
  can: ['read', 'post', 'react'],
  authorize,
  authorizeClaim: authorize,
})
