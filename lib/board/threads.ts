import 'server-only'
import type { Board, MessageView, ThreadView } from '@vercel/board'
import { team } from '@/lib/board'
import type { ChannelAccess } from '@/lib/channels/visibility'
import { MESSAGE_ID_PATTERN } from './limits'
import { currentTask } from '@/lib/tasks/state'
import { asBoardError } from './errors'
import { pages } from './pages'

const REPLIES_PER_PAGE = 200
const MAX_PAGES = 25

export async function findMessage(board: Board, root: MessageView, id: string): Promise<MessageView | null> {
  if (root.id === id) return root
  let page = 0
  const replies = pages(async (after = root.id) => {
    const { replies } = await board.thread(root.id, { after, limit: REPLIES_PER_PAGE })
    const more = replies.length === REPLIES_PER_PAGE && ++page < MAX_PAGES
    return { items: replies, cursor: more ? replies.at(-1)!.id : null }
  })
  for await (const items of replies) {
    const found = items.find((reply) => reply.id === id)
    if (found) return found
  }
  return null
}

export async function readableThread(id: string, access: Pick<ChannelAccess, 'canRead'>, options: { after?: string; limit: number }): Promise<ThreadView | null> {
  if (!MESSAGE_ID_PATTERN.test(id)) return null
  let thread: ThreadView
  try {
    thread = await team.thread(id, options)
  } catch (error) {
    if (asBoardError(error)?.status === 404) return null
    throw error
  }
  return access.canRead(thread.message.channel) ? { ...thread, message: currentTask(thread.message) } : null
}

export async function rootContaining(id: string, access: Pick<ChannelAccess, 'canRead'>): Promise<MessageView | null> {
  return (await readableThread(id, access, { limit: 1 }))?.message ?? null
}

export async function readableRoot(id: string, access: Pick<ChannelAccess, 'canRead'>): Promise<MessageView | null> {
  const root = await rootContaining(id, access)
  return root?.id === id && !root.deleted ? root : null
}
