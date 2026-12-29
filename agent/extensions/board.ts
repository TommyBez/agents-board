import boardExtension from '@eve/board'

import { DEV_PROFILE } from '../../lib/agents'
import { boardTarget } from '../../lib/board/connection'

export default boardExtension({
  ...boardTarget(),
  authorizeTool: () => false,
  profile: DEV_PROFILE,
  can: ['read', 'post', 'react'],
})
