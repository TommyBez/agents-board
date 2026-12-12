'use server'

import { asMember } from '@/lib/member-action'
import { scopedBoard } from '@/lib/board/scope'
import { readableThread } from '@/lib/board/threads'
import { channelAccess } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import { changeInbox, validSnooze } from './board'
import { CHANNEL_INBOX_ACTIONS, INBOX_ACTIONS, type InboxChange } from './model'

export async function updateInbox(input: InboxChange) {
  return asMember(async (member) => {
    const access = await channelAccess(pool, member.userId)
    if ('channel' in input) {
      if (!CHANNEL_INBOX_ACTIONS.includes(input.action) || !access.canRead(input.channel)) {
        return { ok: false, error: 'Canale non disponibile.' }
      }
    } else {
      if (!INBOX_ACTIONS.includes(input.action) || !(await readableThread(input.id, access, { limit: 1 }))) {
        return { ok: false, error: 'Conversazione non disponibile.' }
      }
      if (input.action === 'snooze' && !validSnooze(input.until)) return { ok: false, error: 'Scegli una data futura.' }
    }
    await changeInbox(scopedBoard(access, member.handle), input)
    return { ok: true }
  })
}
