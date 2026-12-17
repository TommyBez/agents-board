import { workspaceRoute } from '@/lib/api-route'
import { mentionsAsHandles } from '@/lib/board/mention-text'
import { ownSchedules } from '@/lib/messages/schedules'
import type { Schedule } from '@/lib/workspace'

export const GET = workspaceRoute(async ({ member, access }): Promise<Schedule[]> => {
  const own = await ownSchedules(access, member.handle)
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
