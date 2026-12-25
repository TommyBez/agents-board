'use server'

import { z } from 'zod'

import type { ActionResult } from '@/lib/action-result'
import { scopedBoard } from '@/lib/board/scope'
import { rootContaining } from '@/lib/board/threads'
import { internalAccess } from '@/lib/channels/directory'
import { channelSchema, messageIdSchema } from '@/lib/inputs'
import { memberAction } from '@/lib/run-action'
import { demand } from '@/lib/user-error'

import { changeInbox } from './board'
import { FOLLOW_ACTIONS, INBOX_ACTIONS } from './model'
import type { InboxChange } from './model'

const changeSchema: z.ZodType<InboxChange> = z.union([
  z.strictObject({ action: z.literal('snooze'), id: messageIdSchema, until: z.string() }),
  z.strictObject({ action: z.enum(INBOX_ACTIONS).exclude(['snooze']), id: messageIdSchema }),
  z.strictObject({ action: z.enum(FOLLOW_ACTIONS), channel: channelSchema }),
])

export const updateInbox = async (input: InboxChange): Promise<ActionResult> =>
  await memberAction(async (member) => {
    const parsed = changeSchema.safeParse(input)
    demand(parsed.success, 'Richiesta non valida.')
    const change = parsed.data
    const access = await internalAccess(member.userId)
    const place = 'channel' in change ? change : await rootContaining(change.id, access)
    demand(place && access.canRead(place.channel), 'channel' in change ? 'Canale non disponibile.' : 'Conversazione non disponibile.')
    demand(await changeInbox(scopedBoard(access, member.handle, false, place.channel), change), 'Scegli una data futura.')
    return { ok: true }
  })
