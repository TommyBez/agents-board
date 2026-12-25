import 'server-only'
import { team } from '@/lib/board'
import { boardPrincipal, isProfileAuthor } from '@/lib/board/connection'
import { mentionsAsHandles } from '@/lib/board/mention-text'
import { readBoards } from '@/lib/board/scope'
import type { ChannelAccess } from '@/lib/channels/visibility'

export const ownSchedules = async (access: ChannelAccess, handle: string) => {
  const [pending, principal] = await Promise.all([
    Promise.all(readBoards(access, handle).map(async (board) => await board.schedules())),
    boardPrincipal(team),
  ])
  const live = await access.recheck()
  return pending.flat().filter((schedule) => live.canRead(schedule.channel) && isProfileAuthor(schedule.by, principal, handle))
}

export const listSchedules = async (access: ChannelAccess, handle: string) => {
  const own = await ownSchedules(access, handle)
  return own
    .flatMap(({ id, channel, re: thread, text, next, every: everyMs, attachments }) =>
      next === null ? [] : { id, channel, thread, text: mentionsAsHandles(text), next, everyMs, files: attachments.length }
    )
    .toSorted((a, b) => a.next.localeCompare(b.next))
}

export type Schedule = Awaited<ReturnType<typeof listSchedules>>[number]
