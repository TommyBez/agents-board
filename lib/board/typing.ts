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

export async function activeInThread(board: Board, channel: string, id: string) {
  return typingView(await board.listTyping({ channel }), channel).filter((item) => item.thread === id)
}
