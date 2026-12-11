import { defineSchedule } from 'eve/schedules'
import { recoverOpenDispatches } from '../lib/handoff'

// Delivers what the administrator authorized but no nudge delivered: a lost request, a cold start, a
// task of Dev's that became ready when another completed. Only records the web app wrote (never a sweep
// of the board), each consumed once; and clears 👀 indicators a crash left behind. Every 15 minutes, the
// most a Hobby plan allows. `eve dev` never fires schedules on their cadence: run it from the dev TUI.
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
