import 'server-only'
import type { Board, MessageView, ThreadView } from '@vercel/board'

import { team } from '@/lib/board'
import type { ChannelAccess } from '@/lib/channels/visibility'
import { currentTask } from '@/lib/tasks/state'
import type { Page } from '@/lib/types'

import { orNull } from './errors'
import { MESSAGE_ID_PATTERN } from './limits'
import { pages } from './pages'

const REPLY_PAGE = 200
const MAX_PAGES = 25

export const repliesOf =
  (board: Board, root: string) =>
  async (after = root): Promise<Page<MessageView>> => {
    const { replies } = await board.thread(root, { after, limit: REPLY_PAGE + 1 })
    return { items: replies.slice(0, REPLY_PAGE), next: replies.length > REPLY_PAGE ? replies[REPLY_PAGE - 1].id : null }
  }

export const findMessage = async (board: Board, root: MessageView, id: string): Promise<MessageView | null> => {
  if (root.id === id) {
    return root
  }
  let read = 0
  for await (const { items } of pages(repliesOf(board, root.id))) {
    const found = items.find((reply) => reply.id === id)
    read += 1
    if (found || read === MAX_PAGES) {
      return found ?? null
    }
  }
  return null
}

export const readableThread = async (
  id: string,
  access: Pick<ChannelAccess, 'canRead'>,
  options: { after?: string; limit: number }
): Promise<ThreadView | null> => {
  const thread = MESSAGE_ID_PATTERN.test(id) ? await orNull(team.thread(id, options)) : null
  return thread && access.canRead(thread.message.channel) ? { ...thread, message: currentTask(thread.message) } : null
}

export const rootContaining = async (id: string, access: Pick<ChannelAccess, 'canRead'>): Promise<MessageView | null> => {
  const thread = await readableThread(id, access, { limit: 1 })
  return thread?.message ?? null
}

export const readableRoot = async (id: string, access: Pick<ChannelAccess, 'canRead'>): Promise<MessageView | null> => {
  const root = await rootContaining(id, access)
  return root?.id === id && !root.deleted ? root : null
}
