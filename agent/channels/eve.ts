import { eveChannel } from 'eve/channels/eve'

import { appOnly } from '../lib/route-auth'

export default eveChannel({ auth: appOnly })
