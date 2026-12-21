import 'server-only'
import { team } from '@/lib/board'

import { scheduleAuthor } from './actors'

export const cancelSchedules = async ({ channel, profiles }: { channel?: string; profiles?: ReadonlySet<string> }): Promise<void> => {
  if (profiles?.size === 0) {
    return
  }
  const pending = await team.schedules({})
  const targets = pending.filter(
    (schedule) => (channel === undefined || schedule.channel === channel) && (!profiles || profiles.has(scheduleAuthor(schedule)))
  )
  const results = await Promise.allSettled(targets.map(async (schedule) => await team.cancelSchedule(schedule.id)))
  const failures = results.filter((result) => result.status === 'rejected').map(({ reason }): unknown => reason)
  if (failures.length) {
    throw new AggregateError(failures, `Could not cancel ${failures.length} schedule(s).`)
  }
}
