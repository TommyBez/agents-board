import { defineSchedule } from 'eve/schedules'
import { RECOVERY_MINUTES } from '../../lib/dev-agent/timing'
import { recoverOpenDispatches } from '../lib/handoff'

// Local Eve schedules run only from the dev TUI.
export default defineSchedule({
  cron: `*/${RECOVERY_MINUTES} * * * *`,
  async run({ to, waitUntil }) {
    waitUntil(
      recoverOpenDispatches(to, waitUntil).then(
        (result) => {
          if (result.tried > 0) console.info('[dev-agent] dispatch recovery:', result)
        },
        (error: unknown) => console.error('[dev-agent] dispatch recovery failed:', error instanceof Error ? error.message : error),
      ),
    )
  },
})
