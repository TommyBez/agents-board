import board from '@eve/board'
import { DEV_PROFILE } from '../../lib/agents'
import { boardTarget } from '../../lib/board/connection'

// Eve matches overrides by filename. The board__* files under agent/tools disable the extension's
// broad capabilities and replace read and reply with operations scoped to the authorized thread.
export default board({
  ...boardTarget(),
  profile: DEV_PROFILE,
  can: ['read', 'post', 'react'],
})
