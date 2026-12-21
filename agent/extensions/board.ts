import board from '@eve/board'

import { DEV_PROFILE } from '../../lib/agents'
import { boardTarget } from '../../lib/board/connection'

export default board({
  ...boardTarget(),
  profile: DEV_PROFILE,
  can: ['read', 'post', 'react'],
})
