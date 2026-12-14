import { memberRoute } from '@/lib/api-route'
import { mentionsAsHandles } from '@/lib/board/mention-text'
import { scopedBoard } from '@/lib/board/scope'
import { channelAccess } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import { ownSchedules } from '@/lib/messages/schedules'
import type { Schedule } from '@/lib/workspace'

export const GET = memberRoute(async ({ member }): Promise<Schedule[]> => {
  const access = await channelAccess(pool, member.userId)
  const own = await ownSchedules(scopedBoard(access, member.handle), access, member.handle)
  return own
    .flatMap((schedule) => {
      if (!schedule.next) return []
      return [
        {
          id: schedule.id,
          channel: schedule.channel,
          thread: schedule.re,
          text: mentionsAsHandles(schedule.text),
          next: schedule.next,
          everyMs: schedule.every,
          files: schedule.attachments.length,
        },
      ]
    })
    .sort((a, b) => a.next.localeCompare(b.next))
})
