'use server'

import { createHash } from 'node:crypto'
import { team } from '@/lib/board'
import { asMember, type ActionResult } from '@/lib/board/action'
import { boardPrincipal, isProfileAuthor, supportsScheduledFiles } from '@/lib/board/connection'
import { fileProblem, MAX_TEXT } from '@/lib/board/limits'
import { REACTIONS } from '@/lib/board/reactions'
import { scopedBoard } from '@/lib/board/scope'
import { findMessage, readableRoot } from '@/lib/board/threads'
import { CHANNEL_PATTERN } from '@/lib/channels/policy'
import { channelVisibility, isReadable } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import { mentionsDev } from '@/lib/dev-agent/authority'
import { notifyDevMessage } from '@/lib/dev-agent/dispatch'
import { resolveMessageText, withExactMentions } from '@/lib/people'
import { mayManageTask } from '@/lib/tasks/policy'

type SendResult = ActionResult & { unresolvedMentions?: string[] }

interface MessageInput {
  channel: string
  text: string
  re?: string
  to?: string
  clientId: string
  files?: File[]
  at?: string
  every?: '1d' | '7d'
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
    if (!CHANNEL_PATTERN.test(input.channel) || !/^[\w-]{8,64}$/.test(input.clientId)) return { ok: false, error: 'Richiesta non valida.' }

    const channel = input.re ? (await readableRoot(input.re, member.userId))?.channel : input.channel
    const { board, canRead } = await scopedBoard(member.userId, member.handle, true)
    if (!channel || input.channel !== channel || !canRead(channel)) return { ok: false, error: 'Canale non trovato.' }
    if (input.at !== undefined && (!Number.isFinite(Date.parse(input.at)) || Date.parse(input.at) <= Date.now())) {
      return { ok: false, error: 'Scegli una data e un’ora future.' }
    }
    if (input.every && (!input.at || !['1d', '7d'].includes(input.every))) return { ok: false, error: 'Ripetizione non valida.' }
    if (input.at && files.length && !supportsScheduledFiles())
      return { ok: false, error: 'Per programmare il messaggio, rimuovi gli allegati.' }
    const exact = await resolveMessageText(text, member, channel, input.to)
    if (!exact) return { ok: false, error: 'Destinatario non disponibile in questo canale.' }
    if (input.at && member.isAdmin && mentionsDev(exact)) return { ok: false, error: 'Per avviare Dev invia subito il messaggio.' }

    const attachments = await Promise.all(files.map((file) => board.upload({ name: file.name, data: file })))
    if (files.length && !isReadable(await channelVisibility(pool, channel, member.userId)))
      return { ok: false, error: 'Canale non disponibile.' }
    const payload = { text: exact, ...(attachments.length ? { attachments } : {}), ...(input.noSync ? { noSync: true } : {}) }
    if (input.at) {
      const schedule = await board.schedule(input.re ? { re: input.re } : channel, { ...payload, at: input.at, every: input.every })
      return { ok: true, id: schedule.id }
    }
    const id = createHash('sha256').update(`${member.userId}\n${input.clientId}`).digest('hex').slice(0, 32)
    const message = input.re ? await board.reply(input.re, { ...payload, id }) : await board.post(channel, { ...payload, id })
    await notifyDevMessage(member, message)

    const unresolved = message.mentions?.filter((mention) => mention.actor === null).map((mention) => mention.written)
    return { ok: true, id: message.id, ...(unresolved?.length ? { unresolvedMentions: [...new Set(unresolved)] } : {}) }
  }, 'Scegli un nome prima di scrivere.')
}

export async function toggleReaction(input: { id: string; emoji: string; remove: boolean }): Promise<ActionResult> {
  return asMember(async (member) => {
    if (!REACTIONS.some((emoji) => emoji === input.emoji)) return { ok: false, error: 'Reazione non supportata.' }
    if (!(await readableRoot(input.id, member.userId))) return { ok: false, error: 'Messaggio non trovato.' }
    await team.as(member.handle).react(input.id, input.emoji, { remove: input.remove })
    return { ok: true }
  }, 'Scegli un nome prima di reagire.')
}

export async function editMessage(input: { id: string; revision: number; text: string }): Promise<ActionResult> {
  return asMember(async (member) => {
    const text = input.text.trim()
    if (!text || text.length > MAX_TEXT || !Number.isSafeInteger(input.revision)) return { ok: false, error: 'Modifica non valida.' }
    const root = await readableRoot(input.id, member.userId)
    if (!root || (input.id === root.id && !mayManageTask(member, root))) return { ok: false, error: 'Messaggio non disponibile.' }
    const message = await findMessage(team, root, input.id)
    if (!message || !isProfileAuthor(message.by, await boardPrincipal(team), member.handle))
      return { ok: false, error: 'Puoi modificare solo i tuoi messaggi.' }
    await team.as(member.handle).edit(input.id, await withExactMentions(text, member, root.channel), { revision: input.revision })
    return { ok: true }
  })
}

export async function cancelScheduledMessage(id: string): Promise<ActionResult> {
  return asMember(async (member) => {
    const { board, canRead } = await scopedBoard(member.userId, member.handle, true)
    const pending = (await board.schedules()).find((schedule) => schedule.id === id)
    if (!pending || !canRead(pending.channel) || !isProfileAuthor(pending.by, await boardPrincipal(team), member.handle)) {
      return { ok: false, error: 'Invio non disponibile.' }
    }
    const { canceled } = await board.cancelSchedule(id)
    return canceled ? { ok: true } : { ok: false, error: 'Invio già concluso.' }
  })
}
