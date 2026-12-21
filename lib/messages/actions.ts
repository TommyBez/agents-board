'use server'

import { refresh } from 'next/cache'
import { z } from 'zod'

import type { ActionResult } from '@/lib/action-result'
import { team } from '@/lib/board'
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
import { runAction } from '@/lib/run-action'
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

export const sendMessage = async (input: z.input<typeof messageSchema>): Promise<SendResult> =>
  await runAction('member', async (member): Promise<SendResult> => {
    const parsed = messageSchema.safeParse(input)
    if (!parsed.success) {
      return { ok: false, error: 'Richiesta non valida.' }
    }
    const { channel, re, clientId, at, every, files, to, noSync } = parsed.data
    const attachmentsOnly = files.length === 1 ? 'Allegato' : 'Allegati'
    const text = parsed.data.text || (files.length ? attachmentsOnly : '')
    const target = re === undefined ? { channel } : { thread: re }
    if (at !== undefined) {
      const { id } = await scheduleMessage(member, target, { text, files, to, noSync }, { at, every })
      refresh()
      return { ok: true, id }
    }
    const message = await postMessage(member, target, { id: idempotentMessageId(member.userId, clientId), text, files, to, noSync })
    refresh()
    const unresolved = (message.mentions ?? []).filter((mention) => mention.actor === null).map((mention) => mention.written)
    return { ok: true, id: message.id, ...(unresolved.length ? { unresolvedMentions: [...new Set(unresolved)] } : {}) }
  })

export const toggleReaction = async (input: { id: string; emoji: string; remove: boolean }): Promise<ActionResult> =>
  await runAction('member', async (member) => {
    if (!REACTIONS.some((emoji) => emoji === input.emoji)) {
      return { ok: false, error: 'Reazione non supportata.' }
    }
    const access = await channelAccess(pool, member.userId, INTERNAL_SCOPE)
    if (!(await rootContaining(input.id, access))) {
      return { ok: false, error: 'Messaggio non trovato.' }
    }
    await team.as(member.handle).react(input.id, input.emoji, { remove: input.remove })
    refresh()
    return { ok: true }
  })

export const editMessage = async (input: { id: string; revision: number; text: string }): Promise<ActionResult> =>
  await runAction('member', async (member) => {
    const text = input.text.trim()
    if (!text || text.length > MAX_TEXT || !Number.isSafeInteger(input.revision)) {
      return { ok: false, error: 'Modifica non valida.' }
    }
    const root = await rootContaining(input.id, await channelAccess(pool, member.userId, INTERNAL_SCOPE))
    if (!root) {
      return { ok: false, error: 'Messaggio non disponibile.' }
    }
    const message = await findMessage(team, root, input.id)
    if (!message || !mayEditMessage(member, message, await boardPrincipal(team))) {
      return { ok: false, error: 'Puoi modificare solo i tuoi messaggi.' }
    }
    await team.as(member.handle).edit(input.id, await withExactMentions(text, member, root.channel), { revision: input.revision })
    refresh()
    return { ok: true }
  })

export const cancelScheduledMessage = async (id: string): Promise<ActionResult> =>
  await runAction('member', async (member) => {
    const access = await channelAccess(pool, member.userId, INTERNAL_SCOPE)
    const schedules = await ownSchedules(access, member.handle)
    const schedule = schedules.find((item) => item.id === id)
    if (!schedule) {
      return { ok: false, error: 'Invio non disponibile.' }
    }
    const { canceled } = await scopedBoard(access, member.handle, true, schedule.channel).cancelSchedule(id)
    if (!canceled) {
      return { ok: false, error: 'Invio già concluso.' }
    }
    refresh()
    return { ok: true }
  })
