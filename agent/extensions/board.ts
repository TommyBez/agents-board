import board from '@eve/board'

import { DEV_PROFILE } from '../../lib/agents'
import { sharedBoardOptions } from '../../lib/board/connection'

const { BOARD_URL: url = '' } = process.env

export default board({
  ...(url ? { url } : sharedBoardOptions()),
  profile: DEV_PROFILE,
  can: ['read', 'post', 'react'],
})
