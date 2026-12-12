import 'server-only'
import type { Board, MessageView, ThreadView } from '@vercel/board'
import { team } from '@/lib/board'
import { channelVisibility, isReadable } from '@/lib/channels/visibility'
import { currentTask } from '@/lib/tasks/policy'
import { pool } from '@/lib/db'
import { asBoardError } from './errors'

// Resolve the exact reply before checking its files or authorship. Knowing an
// attachment ID or another message of this thread never grants access to the file.
export async function findMessage(board: Board, root: MessageView, id: string): Promise<MessageView | null> {
  if (root.id === id) return root
  let after = root.id
  for (let page = 0; page < 25; page++) {
    const { replies } = await board.thread(root.id, { after, limit: 200 })
    const found = replies.find((reply) => reply.id === id)
    if (found) return found
    if (replies.length < 200) return null
    after = replies.at(-1)!.id
  }
  return null
}

const MESSAGE_ID = /^[\w-]{1,128}$/

// Board resolves either a root or a reply ID to the containing thread.
export async function readableThread(id: string, userId: string, options?: { after?: string; limit: number }): Promise<ThreadView | null> {
  if (!MESSAGE_ID.test(id)) return null
  let thread: ThreadView
  try {
    thread = await team.thread(id, options)
  } catch (error) {
    if (asBoardError(error)?.status === 404) return null
    throw error
  }
  const visibility = await channelVisibility(pool, thread.message.channel, userId)
  return isReadable(visibility) ? { ...thread, message: currentTask(thread.message) } : null
}

export async function readableRoot(id: string, userId: string) {
  return (await readableThread(id, userId, { limit: 1 }))?.message ?? null
}
