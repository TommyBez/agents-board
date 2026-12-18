'use server'

import { refresh } from 'next/cache'
import { z } from 'zod'
import { team } from '@/lib/board'
import type { ActionResult } from '@/lib/action-result'
import { runAction } from '@/lib/run-action'
import { boardPrincipal } from '@/lib/board/connection'
import { MAX_TEXT } from '@/lib/board/limits'
import { scopedBoard } from '@/lib/board/scope'
import { findMessage, rootContaining } from '@/lib/board/threads'
import { channelAccess, INTERNAL_SCOPE } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import { channelSchema, clientIdSchema, idempotentMessageId, messageIdSchema } from '@/lib/inputs'
import { REACTIONS } from '@/lib/messages/reactions'
import { REPEATS } from '@/lib/messages/repeats'
import { ownSchedules } from '@/lib/messages/schedules'
import { postMessage, scheduleMessage } from '@/lib/messages/send'
import { withExactMentions } from '@/lib/people'
import { mayEditMessage } from '@/lib/tasks/policy'

type SendResult = ActionResult & { unresolvedMentions?: string[] }

const messageSchema = z.object({
  channel: channelSchema,
  text: z.string().trim(),
  re: messageIdSchema.optional(),
  to: z.string().optional(),
  clientId: clientIdSchema,
  files: z.array(z.instanceof(File)).default([]),
  at: z.string().optional(),
  every: z.enum(REPEATS.map(({ every }) => every)).optional(),
  noSync: z.boolean().optional(),
})

export async function sendMessage(input: z.input<typeof messageSchema>): Promise<SendResult> {
  return runAction('member', async (member): Promise<SendResult> => {
    const parsed = messageSchema.safeParse(input)
    if (!parsed.success) return { ok: false, error: 'Richiesta non valida.' }
    const { channel, re, clientId, at, every, files, to, noSync } = parsed.data
    const text = parsed.data.text || (files.length ? (files.length === 1 ? 'Allegato' : 'Allegati') : '')
    const target = re ? { thread: re } : { channel }
    if (at !== undefined) {
      const { id } = await scheduleMessage(member, target, { text, files, to, noSync }, { at, every })
      refresh()
      return { ok: true, id }
    }
    const message = await postMessage(member, target, { id: idempotentMessageId(member.userId, clientId), text, files, to, noSync })
    refresh()
    const unresolved = message.mentions?.filter((mention) => mention.actor === null).map((mention) => mention.written)
    return { ok: true, id: message.id, ...(unresolved?.length ? { unresolvedMentions: [...new Set(unresolved)] } : {}) }
  })
}

export async function toggleReaction(input: { id: string; emoji: string; remove: boolean }): Promise<ActionResult> {
  return runAction('member', async (member) => {
    if (!REACTIONS.some((emoji) => emoji === input.emoji)) return { ok: false, error: 'Reazione non supportata.' }
    const access = await channelAccess(pool, member.userId, INTERNAL_SCOPE)
    if (!(await rootContaining(input.id, access))) return { ok: false, error: 'Messaggio non trovato.' }
    await team.as(member.handle).react(input.id, input.emoji, { remove: input.remove })
    refresh()
    return { ok: true }
  })
}

export async function editMessage(input: { id: string; revision: number; text: string }): Promise<ActionResult> {
  return runAction('member', async (member) => {
    const text = input.text.trim()
    if (!text || text.length > MAX_TEXT || !Number.isSafeInteger(input.revision)) return { ok: false, error: 'Modifica non valida.' }
    const root = await rootContaining(input.id, await channelAccess(pool, member.userId, INTERNAL_SCOPE))
    if (!root) return { ok: false, error: 'Messaggio non disponibile.' }
    const message = await findMessage(team, root, input.id)
    if (!message || !mayEditMessage(member, message, await boardPrincipal(team))) {
      return { ok: false, error: 'Puoi modificare solo i tuoi messaggi.' }
    }
    await team.as(member.handle).edit(input.id, await withExactMentions(text, member, root.channel), { revision: input.revision })
    refresh()
    return { ok: true }
  })
}

export async function cancelScheduledMessage(id: string): Promise<ActionResult> {
  return runAction('member', async (member) => {
    const access = await channelAccess(pool, member.userId, INTERNAL_SCOPE)
    const schedule = (await ownSchedules(access, member.handle)).find((item) => item.id === id)
    if (!schedule) return { ok: false, error: 'Invio non disponibile.' }
    const { canceled } = await scopedBoard(access, member.handle, true, schedule.channel).cancelSchedule(id)
    if (!canceled) return { ok: false, error: 'Invio già concluso.' }
    refresh()
    return { ok: true }
  })
}
