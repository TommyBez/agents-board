import 'server-only'
import { settleAll } from '@/lib/batches'
import { team } from '@/lib/board'

import { scheduleAuthor } from './actors'

interface ScheduleOwners {
  channels?: ReadonlySet<string>
  profiles?: ReadonlySet<string>
}

export const cancelSchedules = async ({ channels, profiles }: ScheduleOwners): Promise<void> => {
  if (profiles?.size === 0) {
    return
  }
  const pending = await team.schedules({})
  const targets = pending.filter(
    (schedule) => (!channels || channels.has(schedule.channel)) && (!profiles || profiles.has(scheduleAuthor(schedule)))
  )
  await settleAll(targets.map(async ({ id }) => await team.cancelSchedule(id)))
}
