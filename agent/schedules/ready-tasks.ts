import { defineSchedule } from 'eve/schedules'
import { sweepReadyTasks } from '../lib/handoff'

// Picks up tasks assigned to dev that became ready on their own: dependents of a task the agent or
// someone else completed, or a dispatch the app couldn't deliver. Only the admin's own tasks (lib/handoff.ts).
// `eve dev` never fires schedules on their cadence: locally, run it from the dev TUI or POST the
// app's sweep dispatch instead.
export default defineSchedule({
  cron: '*/5 * * * *',
  async run({ to, waitUntil }) {
    waitUntil(
      sweepReadyTasks(to, waitUntil).then(
        (result) => {
          if (result.status !== 'started' || result.count > 0) console.info('[dev-agent] ready-task sweep:', result)
        },
        (error: unknown) => console.error('[dev-agent] ready-task sweep failed:', error instanceof Error ? error.message : error),
      ),
    )
  },
})
