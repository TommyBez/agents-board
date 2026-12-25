import 'server-only'
import type { Board, TypingView } from '@vercel/board'

import { actorHandle } from './connection'

export const typingView = (items: TypingView[], channel: string) =>
  items
    .filter((item) => item.channel === channel)
    .map(({ thread, actor, status }) => ({
      thread,
      handle: actorHandle(actor.id),
      status: status ?? null,
    }))

export const activeInThread = async (board: Board, channel: string, id: string) =>
  typingView(await board.listTyping({ channel }), channel).filter((item) => item.thread === id)
