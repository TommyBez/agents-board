import { defineSchedule } from 'eve/schedules'
import { recoverOpenDispatches } from '../lib/handoff'

// Hobby allows a 15-minute cadence. Local Eve schedules run only from the dev TUI.
export default defineSchedule({
  cron: '*/15 * * * *',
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
