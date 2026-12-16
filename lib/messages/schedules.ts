import 'server-only'
import { team } from '@/lib/board'
import { boardPrincipal, isProfileAuthor } from '@/lib/board/connection'
import { readBoards } from '@/lib/board/scope'
import type { ChannelAccess } from '@/lib/channels/visibility'

export async function ownSchedules(access: ChannelAccess, handle: string) {
  const [pending, principal] = await Promise.all([
    Promise.all(readBoards(access, handle).map((board) => board.schedules())),
    boardPrincipal(team),
  ])
  const live = await access.recheck()
  return pending.flat().filter((schedule) => live.canRead(schedule.channel) && isProfileAuthor(schedule.by, principal, handle))
}
