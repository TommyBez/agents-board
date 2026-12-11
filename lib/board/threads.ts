import 'server-only'
import type { ThreadView } from '@vercel/board'
import { team } from '@/lib/board'
import { channelVisibility, isReadable } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import { asBoardError } from './errors'

const MESSAGE_ID = /^[\w-]{1,128}$/

// Board resolves either a root or a reply ID to the containing thread.
export async function readableThread(id: string, userId: string, options?: { limit: number }): Promise<ThreadView | null> {
  if (!MESSAGE_ID.test(id)) return null
  let thread: ThreadView
  try {
    thread = await team.thread(id, options)
  } catch (error) {
    if (asBoardError(error)?.status === 404) return null
    throw error
  }
  const visibility = await channelVisibility(pool, thread.message.channel, userId)
  return isReadable(visibility) ? thread : null
}

export async function readableRoot(id: string, userId: string) {
  return (await readableThread(id, userId, { limit: 1 }))?.message ?? null
}
