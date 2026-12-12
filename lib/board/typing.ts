import 'server-only'
import type { Board, TypingView } from '@vercel/board'
import type { LiveStatus } from '@/lib/messages/typing'
import { actorHandle } from './connection'

export function typingView(items: TypingView[], channel: string): LiveStatus[] {
  return items
    .filter((item) => item.channel === channel)
    .map(({ thread, actor, status }) => ({
      thread,
      handle: actorHandle(actor.id),
      status: status ?? null,
    }))
}

// Typing is optional on older Board servers. Never fail a thread read for a
// transient status or make a reader wait for another participant.
export async function activeInThread(board: Board, channel: string, id: string) {
  try {
    const items = await board.listTyping({ channel }, { signal: AbortSignal.timeout(1500) })
    return typingView(items, channel).filter((item) => item.thread === id)
  } catch {
    return []
  }
}
