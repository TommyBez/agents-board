'use server'

import { team } from '@/lib/board'
import { asMember, type ActionResult } from '@/lib/member-action'
import { boardDeployment, boardPrincipal } from '@/lib/board/connection'
import { MAX_TEXT } from '@/lib/board/limits'
import { scopedBoard } from '@/lib/board/scope'
import { findMessage, readableThread } from '@/lib/board/threads'
import { CHANNEL_PATTERN } from '@/lib/channels/policy'
import { channelAccess, channelVisibility, isReadable } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import { devMessagePosted, startsDev } from '@/lib/dev-agent/app'
import { CLIENT_ID_PATTERN, idempotentMessageId } from '@/lib/inputs'
import { fileProblem } from '@/lib/messages/attachments'
import { REACTIONS } from '@/lib/messages/reactions'
import { isRepeat, scheduleProblem, type Repeat } from '@/lib/messages/repeats'
import { ownSchedules } from '@/lib/messages/schedules'
import { MentionError } from '@/lib/mentions'
import { withExactMentions } from '@/lib/people'
import { mayEditMessage, mayManageTask } from '@/lib/tasks/policy'

type SendResult = ActionResult & { unresolvedMentions?: string[] }

interface MessageInput {
  channel: string
  text: string
  re?: string
  to?: string
  clientId: string
  files?: File[]
  at?: string
  every?: Repeat
  noSync?: boolean
}

export async function sendMessage(input: MessageInput): Promise<SendResult> {
  return asMember<SendResult>(async (member) => {
    const files = input.files ?? []
    if (!Array.isArray(files) || files.some((file) => !(file instanceof File))) return { ok: false, error: 'Allegati non validi.' }
    const problem = fileProblem(files)
    if (problem) return { ok: false, error: problem }
    const text = input.text.trim() || (files.length ? (files.length === 1 ? 'Allegato' : 'Allegati') : '')
    if (!text || text.length > MAX_TEXT) return { ok: false, error: `Il messaggio deve avere tra 1 e ${MAX_TEXT} caratteri.` }
    if (!CHANNEL_PATTERN.test(input.channel) || !CLIENT_ID_PATTERN.test(input.clientId) || (input.to !== undefined && typeof input.to !== 'string'))
      return { ok: false, error: 'Richiesta non valida.' }

    const access = await channelAccess(pool, member.userId)
    const root = input.re ? (await readableThread(input.re, access, { limit: 1 }))?.message : undefined
    const channel = input.re ? root?.channel : input.channel
    const board = scopedBoard(access, member.handle, true, channel)
    if (!channel || input.channel !== channel || !access.canRead(channel)) return { ok: false, error: 'Canale non trovato.' }
    const late = input.at !== undefined ? scheduleProblem(input.at) : null
    if (late) return { ok: false, error: late }
    if (input.every && (!input.at || !isRepeat(input.every))) return { ok: false, error: 'Ripetizione non valida.' }
    if (input.at && files.length && !boardDeployment().scheduledFiles)
      return { ok: false, error: 'Per programmare il messaggio, rimuovi gli allegati.' }
    const exact = await withExactMentions(text, member, channel, { to: input.to }).catch((error) => {
      if (error instanceof MentionError) return null
      throw error
    })
    if (!exact) return { ok: false, error: 'Destinatario non disponibile in questo canale.' }
    if (input.at && (await startsDev(member, { text: exact, re: root?.id ?? null, channel }))) return { ok: false, error: 'Per avviare Dev invia subito il messaggio.' }

    const attachments = await Promise.all(files.map((file) => board.upload({ name: file.name, data: file })))
    if (files.length && !isReadable(await channelVisibility(pool, channel, member.userId)))
      return { ok: false, error: 'Canale non disponibile.' }
    const payload = { text: exact, ...(attachments.length ? { attachments } : {}), ...(input.noSync ? { noSync: true } : {}) }
    if (input.at) {
      const schedule = await board.schedule(input.re ? { re: input.re } : channel, { ...payload, at: input.at, every: input.every })
      return { ok: true, id: schedule.id }
    }
    const id = idempotentMessageId(member.userId, input.clientId)
    const message = input.re ? await board.reply(input.re, { ...payload, id }) : await board.post(channel, { ...payload, id })
    await devMessagePosted(member, message)

    const unresolved = message.mentions?.filter((mention) => mention.actor === null).map((mention) => mention.written)
    return { ok: true, id: message.id, ...(unresolved?.length ? { unresolvedMentions: [...new Set(unresolved)] } : {}) }
  }, 'Scegli un nome prima di scrivere.')
}

export async function toggleReaction(input: { id: string; emoji: string; remove: boolean }): Promise<ActionResult> {
  return asMember(async (member) => {
    if (!REACTIONS.some((emoji) => emoji === input.emoji)) return { ok: false, error: 'Reazione non supportata.' }
    if (!(await readableThread(input.id, await channelAccess(pool, member.userId), { limit: 1 }))) return { ok: false, error: 'Messaggio non trovato.' }
    await team.as(member.handle).react(input.id, input.emoji, { remove: input.remove })
    return { ok: true }
  }, 'Scegli un nome prima di reagire.')
}

export async function editMessage(input: { id: string; revision: number; text: string }): Promise<ActionResult> {
  return asMember(async (member) => {
    const text = input.text.trim()
    if (!text || text.length > MAX_TEXT || !Number.isSafeInteger(input.revision)) return { ok: false, error: 'Modifica non valida.' }
    const root = (await readableThread(input.id, await channelAccess(pool, member.userId), { limit: 1 }))?.message
    if (!root || (input.id === root.id && !mayManageTask(member, root))) return { ok: false, error: 'Messaggio non disponibile.' }
    const message = await findMessage(team, root, input.id)
    if (!message || !mayEditMessage(member, message, await boardPrincipal(team)))
      return { ok: false, error: 'Puoi modificare solo i tuoi messaggi.' }
    await team.as(member.handle).edit(input.id, await withExactMentions(text, member, root.channel), { revision: input.revision })
    return { ok: true }
  })
}

export async function cancelScheduledMessage(id: string): Promise<ActionResult> {
  return asMember(async (member) => {
    const access = await channelAccess(pool, member.userId)
    const schedule = (await ownSchedules(access, member.handle)).find((item) => item.id === id)
    if (!schedule) return { ok: false, error: 'Invio non disponibile.' }
    const { canceled } = await scopedBoard(access, member.handle, true, schedule.channel).cancelSchedule(id)
    return canceled ? { ok: true } : { ok: false, error: 'Invio già concluso.' }
  })
}
