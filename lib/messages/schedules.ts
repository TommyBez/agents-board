import 'server-only'
import { team } from '@/lib/board'
import { boardPrincipal, isProfileAuthor } from '@/lib/board/connection'
import { mentionsAsHandles } from '@/lib/board/mention-text'
import { readBoards } from '@/lib/board/scope'
import type { ChannelAccess } from '@/lib/channels/visibility'
import type { SpaceSession } from '@/lib/spaces/session'

export interface Schedule {
  id: string
  channel: string
  thread: string | null
  text: string
  next: string
  everyMs: number | null
  files: string[]
}

export const ownSchedules = async (access: ChannelAccess, handle: string) => {
  const [pending, principal] = await Promise.all([
    Promise.all(readBoards(access, handle).map(async (board) => await board.schedules())),
    boardPrincipal(team),
  ])
  const live = await access.recheck()
  return pending.flat().filter((schedule) => live.canRead(schedule.channel) && isProfileAuthor(schedule.by, principal, handle))
}

export const listSchedules = async ({ member, access }: SpaceSession): Promise<Schedule[]> => {
  const own = await ownSchedules(access, member.handle)
  return own
    .flatMap((schedule) => {
      if (schedule.next === null) {
        return []
      }
      return [
        {
          id: schedule.id,
          channel: access.at(schedule.channel).name,
          thread: schedule.re,
          text: mentionsAsHandles(schedule.text),
          next: schedule.next,
          everyMs: schedule.every,
          files: schedule.attachments.map(({ name }) => name),
        },
      ]
    })
    .toSorted((a, b) => a.next.localeCompare(b.next))
}
