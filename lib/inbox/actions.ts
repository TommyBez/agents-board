'use server'

import { asMember } from '@/lib/board/action'
import { scopedBoard } from '@/lib/board/scope'
import { readableRoot } from '@/lib/board/threads'
import { CHANNEL_PATTERN } from '@/lib/channels/policy'
import { changeInbox, validSnooze } from './board'
import { INBOX_ACTIONS, type InboxChange } from './model'

export async function updateInbox(input: InboxChange) {
  return asMember(async (member) => {
    const { board, canRead } = await scopedBoard(member.userId, member.handle)
    if ('channel' in input) {
      if (!['follow', 'unfollow'].includes(input.action) || !CHANNEL_PATTERN.test(input.channel) || !canRead(input.channel)) {
        return { ok: false, error: 'Canale non disponibile.' }
      }
    } else {
      if (!INBOX_ACTIONS.includes(input.action) || !(await readableRoot(input.id, member.userId))) {
        return { ok: false, error: 'Conversazione non disponibile.' }
      }
      if (input.action === 'snooze' && !validSnooze(input.until)) return { ok: false, error: 'Scegli una data futura.' }
    }
    await changeInbox(board, input)
    return { ok: true }
  })
}
