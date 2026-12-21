'use server'

import { refresh } from 'next/cache'
import { z } from 'zod'

import type { ActionResult } from '@/lib/action-result'
import { scopedBoard } from '@/lib/board/scope'
import { rootContaining } from '@/lib/board/threads'
import { channelAccess, INTERNAL_SCOPE } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import { channelSchema, messageIdSchema } from '@/lib/inputs'
import { runAction } from '@/lib/run-action'

import { changeInbox } from './board'
import { FOLLOW_ACTIONS, INBOX_ACTIONS } from './model'
import type { InboxChange } from './model'

const changeSchema: z.ZodType<InboxChange> = z.union([
  z.strictObject({ action: z.literal('snooze'), id: messageIdSchema, until: z.string() }),
  z.strictObject({ action: z.enum(INBOX_ACTIONS).exclude(['snooze']), id: messageIdSchema }),
  z.strictObject({ action: z.enum(FOLLOW_ACTIONS), channel: channelSchema }),
])

export const updateInbox = async (input: InboxChange): Promise<ActionResult> =>
  await runAction('member', async (member) => {
    const parsed = changeSchema.safeParse(input)
    if (!parsed.success) {
      return { ok: false, error: 'Richiesta non valida.' }
    }
    const change = parsed.data
    const access = await channelAccess(pool, member.userId, INTERNAL_SCOPE)
    const root = 'channel' in change ? null : await rootContaining(change.id, access)
    const channel = 'channel' in change ? change.channel : root?.channel
    if (channel === undefined || !access.canRead(channel)) {
      return { ok: false, error: 'channel' in change ? 'Canale non disponibile.' : 'Conversazione non disponibile.' }
    }
    const outcome = await changeInbox(scopedBoard(access, member.handle, false, channel), change)
    if (!outcome.ok) {
      return { ok: false, error: 'Scegli una data futura.' }
    }
    refresh()
    return outcome
  })
