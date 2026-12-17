import { workspaceRoute } from '@/lib/api-route'
import { readBoards } from '@/lib/board/scope'

export const GET = workspaceRoute(async ({ member, access }): Promise<string[]> => {
  const pages = await Promise.all(readBoards(access, member.handle).map((board) => board.inbox.follows()))
  const live = await access.recheck()
  return pages.flatMap(({ follows }) => follows.flatMap((item) => (item.channel && live.canRead(item.channel) ? [item.channel] : [])))
})
