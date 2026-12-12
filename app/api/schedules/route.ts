import { apiMember, boardJson } from '@/app/api/board-response'
import { boardPrincipal, isProfileAuthor } from '@/lib/board/connection'
import { mentionsAsHandles } from '@/lib/board/mention-text'
import { team } from '@/lib/board'
import { scopedBoard } from '@/lib/board/scope'
import { channelAccess } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'

export async function GET() {
  const member = await apiMember()
  if (member instanceof Response) return member
  const { board } = await scopedBoard(member.userId, member.handle)
  const [pending, principal] = await Promise.all([board.schedules(), boardPrincipal(team)])
  const { canRead } = await channelAccess(pool, member.userId)
  return boardJson(
    pending
      .flatMap((schedule) => {
        if (!schedule.next || !canRead(schedule.channel) || !isProfileAuthor(schedule.by, principal, member.handle)) return []
        return [
          {
            id: schedule.id,
            channel: schedule.channel,
            thread: schedule.re,
            text: mentionsAsHandles(schedule.text),
            next: schedule.next,
            every: schedule.every,
            files: schedule.attachments.length,
          },
        ]
      })
      .sort((a, b) => a.next.localeCompare(b.next)),
  )
}
