import 'server-only'
import { team } from '@/lib/board'
import { scheduleAuthor } from './actors'

// Board keeps scheduled replies under their thread's channel. They survive revocation,
// and even a deleted identity still owns them, so use the full list of pending schedules.
export async function cancelSchedules({ channel, profiles }: { channel?: string; profiles?: ReadonlySet<string> }): Promise<void> {
  if (profiles?.size === 0) return
  const pending = await team.schedules({})
  const targets = pending.filter((schedule) =>
    (channel === undefined || schedule.channel === channel) && (!profiles || profiles.has(scheduleAuthor(schedule))),
  )
  const results = await Promise.allSettled(targets.map((schedule) => team.cancelSchedule(schedule.id)))
  const failures = results.flatMap((result) => result.status === 'rejected' ? [result.reason] : [])
  if (failures.length) throw new AggregateError(failures, `Could not cancel ${failures.length} schedule(s).`)
}
