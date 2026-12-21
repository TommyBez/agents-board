import { defineSchedule } from 'eve/schedules'

import { failureMessage } from '../../lib/db/failure'
import { RECOVERY_MINUTES } from '../../lib/dev-agent/timing'
import { recoverOpenDispatches } from '../lib/handoff'

export default defineSchedule({
  cron: `*/${RECOVERY_MINUTES} * * * *`,
  run({ to, waitUntil }) {
    const recover = async () => {
      try {
        const result = await recoverOpenDispatches(to, waitUntil)
        if (result.tried > 0) {
          console.info('[dev-agent] dispatch recovery:', result)
        }
      } catch (error) {
        console.error('[dev-agent] dispatch recovery failed:', failureMessage(error))
      }
    }
    waitUntil(recover())
  },
})
