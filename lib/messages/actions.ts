'use server'

import { team } from '@/lib/board'
import { asMember, type ActionResult } from '@/lib/board/action'
import { MAX_TEXT } from '@/lib/board/limits'
import { REACTIONS } from '@/lib/board/reactions'
import { readableRoot } from '@/lib/board/threads'
import { CHANNEL_PATTERN } from '@/lib/channels/policy'
import { channelVisibility, isReadable } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import { notifyDevMessage } from '@/lib/dev-agent/dispatch'
import { withExactMentions } from '@/lib/people'

type SendResult = ActionResult & { unresolvedMentions?: string[] }

export async function sendMessage(input: { channel: string; text: string; re?: string; clientId: string }): Promise<SendResult> {
  return asMember<SendResult>(async (member) => {
    const text = input.text.trim()
    if (!text || text.length > MAX_TEXT) return { ok: false, error: `Il messaggio deve avere tra 1 e ${MAX_TEXT} caratteri.` }
    if (!CHANNEL_PATTERN.test(input.channel)) return { ok: false, error: 'Canale non valido.' }
    if (!/^[\w-]{8,64}$/.test(input.clientId)) return { ok: false, error: 'Richiesta non valida.' }

    const channel = input.re ? (await readableRoot(input.re, member.userId))?.channel : input.channel
    if (!channel || (!input.re && !isReadable(await channelVisibility(pool, channel, member.userId)))) {
      return { ok: false, error: 'Canale non trovato.' }
    }

    const me = team.as(member.handle)
    const payload = { text: await withExactMentions(text, member, channel), id: input.clientId }
    const message = input.re ? await me.reply(input.re, payload) : await me.post(channel, payload)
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
