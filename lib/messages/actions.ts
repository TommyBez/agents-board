'use server'

import { refresh } from 'next/cache'
import { z } from 'zod'

import type { ActionResult } from '@/lib/action-result'
import { team } from '@/lib/board'
import { boardPrincipal } from '@/lib/board/connection'
import { MAX_TEXT } from '@/lib/board/limits'
import { scopedBoard } from '@/lib/board/scope'
import { findMessage, rootContaining } from '@/lib/board/threads'
import { db } from '@/lib/db'
import { channelSchema, clientIdSchema, idempotentMessageId, messageIdSchema } from '@/lib/inputs'
import { REACTIONS } from '@/lib/messages/reactions'
import { REPEATS } from '@/lib/messages/repeats'
import { ownSchedules } from '@/lib/messages/schedules'
import { postMessage, scheduleMessage, changeSchedule } from '@/lib/messages/send'
import { runInSpace } from '@/lib/run-action'
import { withExactMentions } from '@/lib/spaces/directory'
import { isUnderEvaluation } from '@/lib/tasks/decisions'
import { TaskRefusalError } from '@/lib/tasks/outcomes'
import { mayEditMessage } from '@/lib/tasks/permissions'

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

export const sendMessage = async ({ space, ...input }: z.input<typeof messageSchema> & { space: string }): Promise<SendResult> =>
  await runInSpace(space, async (session): Promise<SendResult> => {
    const parsed = messageSchema.safeParse(input)
    if (!parsed.success) {
      return { ok: false, error: 'Richiesta non valida.' }
    }
    const { channel, re, clientId, at, every, files, to, noSync } = parsed.data
    const attachmentsOnly = files.length === 1 ? 'Allegato' : 'Allegati'
    const text = parsed.data.text || (files.length ? attachmentsOnly : '')
    const target = re === undefined ? { channel } : { thread: re }
    if (at !== undefined) {
      const { id } = await scheduleMessage(session, target, { text, files, to, noSync }, { at, every })
      refresh()
      return { ok: true, id }
    }
    const id = idempotentMessageId(session.member.userId, clientId)
    const message = await postMessage(session, target, { id, text, files, to, noSync })
    refresh()
    const unresolved = (message.mentions ?? []).filter((mention) => mention.actor === null).map((mention) => mention.written)
    return { ok: true, id: message.id, ...(unresolved.length ? { unresolvedMentions: [...new Set(unresolved)] } : {}) }
  })

export const toggleReaction = async (input: { space: string; id: string; emoji: string; remove: boolean }): Promise<ActionResult> =>
  await runInSpace(input.space, async ({ member, access }) => {
    if (!REACTIONS.some((emoji) => emoji === input.emoji)) {
      return { ok: false, error: 'Reazione non supportata.' }
    }
    const root = await rootContaining(input.id, access)
    if (!root) {
      return { ok: false, error: 'Messaggio non trovato.' }
    }
    await scopedBoard(access, member.handle, true, root.channel).react(input.id, input.emoji, { remove: input.remove })
    refresh()
    return { ok: true }
  })

export const editMessage = async (input: { space: string; id: string; revision: number; text: string }): Promise<ActionResult> =>
  await runInSpace(input.space, async ({ member, space, access, agents }) => {
    const text = input.text.trim()
    if (!text || text.length > MAX_TEXT || !Number.isSafeInteger(input.revision)) {
      return { ok: false, error: 'Modifica non valida.' }
    }
    const root = await rootContaining(input.id, access)
    if (!root) {
      return { ok: false, error: 'Messaggio non disponibile.' }
    }
    const message = await findMessage(team, root, input.id)
    if (!message || !mayEditMessage({ person: member, agents }, message, await boardPrincipal(team))) {
      return { ok: false, error: 'Puoi modificare solo i tuoi messaggi.' }
    }
    if (await isUnderEvaluation(db, space.id, message)) {
      throw new TaskRefusalError('proposal_frozen')
    }
    const edited = await withExactMentions(text, space, access.at(root.channel), { agents })
    await scopedBoard(access, member.handle, true, root.channel).edit(input.id, edited, { revision: input.revision })
    refresh()
    return { ok: true }
  })

export const cancelScheduledMessage = async ({ space, id }: { space: string; id: string }): Promise<ActionResult> =>
  await runInSpace(space, async ({ member, access }) => {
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

const scheduleChange = z.discriminatedUnion('now', [
  z.object({ now: z.literal(true) }),
  z.object({
    now: z.literal(false),
    text: z.string().trim(),
    at: z.iso.datetime(),
    every: z.union([messageSchema.shape.every, z.literal('keep')]),
  }),
])
export const updateScheduledMessage = async (space: string, id: string, next: string, input: unknown): Promise<ActionResult> =>
  await runInSpace(space, async (session) => {
    const parsed = scheduleChange.safeParse(input)
    if (!parsed.success) {
      return { ok: false, error: 'Controlla il messaggio e la data di invio.' }
    }
    await changeSchedule(session, id, next, parsed.data)
    refresh()
    return { ok: true }
  })
