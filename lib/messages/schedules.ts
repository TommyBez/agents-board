import 'server-only'
import type { Board } from '@vercel/board'
import { team } from '@/lib/board'
import { boardPrincipal, isProfileAuthor } from '@/lib/board/connection'
import type { ChannelAccess } from '@/lib/channels/visibility'

export async function ownSchedules(board: Board, access: ChannelAccess, handle: string) {
  const [pending, principal, { canRead }] = await Promise.all([board.schedules(), boardPrincipal(team), access.recheck()])
  return pending.filter((schedule) => canRead(schedule.channel) && isProfileAuthor(schedule.by, principal, handle))
}
