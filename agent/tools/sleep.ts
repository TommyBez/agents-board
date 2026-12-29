import { createSleep } from 'eve/tools/sleep'

import { LEASE_CHECK_MS } from '../../lib/dev-agent/timing'

export default Object.assign(createSleep({ maxSeconds: LEASE_CHECK_MS / 1000 }), {
  label: { start: () => 'Aspetta' },
})
