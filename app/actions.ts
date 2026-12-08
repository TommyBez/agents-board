'use server'

import { after } from 'next/server'
import { and, eq } from 'drizzle-orm'
import { DEFAULT_CHANNELS, team } from '@/lib/board'
import { findMentionedAgents } from '@/lib/agents'
import { runAgent } from '@/lib/agent-runner'
import { isValidHandle } from '@/lib/chat'
import { canAccessChannel, channelOfMessage, isPrivateChannel } from '@/lib/channel-access'
import { getSessionUser } from '@/lib/session'
import { db } from '@/lib/db'
import { channelMember, privateChannel, profile } from '@/lib/db/schema'

const MAX_TEXT = 4_000
const ALLOWED_REACTIONS = new Set(['thumbs_up', 'eyes', 'white_check_mark', 'rocket', 'thinking_face', 'heart'])

interface ActionResult {
  ok: boolean
  error?: string
  id?: string
}

function validChannel(channel: string): boolean {
  return /^[a-z0-9][a-z0-9-]{0,31}$/.test(channel)
}

async function getMember() {
  const user = await getSessionUser()
  return user?.handle ? { userId: user.userId, handle: user.handle } : null
}

export async function claimHandle(_: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const user = await getSessionUser()
  if (!user) return { ok: false, error: 'Accedi prima di scegliere un handle.' }
  if (user.handle) return { ok: false, error: 'Hai già un handle.' }
  const handle = String(formData.get('handle') ?? '').trim().toLowerCase()
  if (!isValidHandle(handle)) return { ok: false, error: 'Usa 2-24 caratteri: lettere minuscole, numeri, - o _ (non il nome di un agente).' }

  const inserted = await db.insert(profile).values({ userId: user.userId, handle }).onConflictDoNothing().returning({ handle: profile.handle })
  if (inserted.length === 0) return { ok: false, error: 'Questo handle è già in uso.' }
  return { ok: true }
}

export async function sendMessage(input: { channel: string; text: string; re?: string; clientId: string }): Promise<ActionResult> {
  const member = await getMember()
  if (!member) return { ok: false, error: 'Scegli un nome prima di scrivere.' }
  const text = input.text.trim()
  if (!text || text.length > MAX_TEXT) return { ok: false, error: `Il messaggio deve avere tra 1 e ${MAX_TEXT} caratteri.` }
  if (!validChannel(input.channel)) return { ok: false, error: 'Canale non valido.' }
  if (!/^[\w-]{8,64}$/.test(input.clientId)) return { ok: false, error: 'Richiesta non valida.' }

  const targetChannel = input.re ? await channelOfMessage(input.re) : input.channel
  if (!targetChannel || !(await canAccessChannel(targetChannel, member.userId))) return { ok: false, error: 'Canale non trovato.' }

  const me = team.as(member.handle)
  const message = input.re
    ? await me.reply(input.re, { text, id: input.clientId })
    : await me.post(targetChannel, { text, id: input.clientId })

  const agents = findMentionedAgents(text)
  if (agents.length > 0) after(() => Promise.all(agents.map((agent) => runAgent(agent, message.id))))

  return { ok: true, id: message.id }
}

export async function toggleReaction(input: { id: string; emoji: string; remove: boolean }): Promise<ActionResult> {
  const member = await getMember()
  if (!member) return { ok: false, error: 'Scegli un nome prima di reagire.' }
  if (!ALLOWED_REACTIONS.has(input.emoji)) return { ok: false, error: 'Reazione non supportata.' }
  const channel = await channelOfMessage(input.id)
  if (!channel || !(await canAccessChannel(channel, member.userId))) return { ok: false, error: 'Messaggio non trovato.' }
  await team.as(member.handle).react(input.id, input.emoji, { remove: input.remove })
  return { ok: true }
}

export async function createChannel(_: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const member = await getMember()
  if (!member) return { ok: false, error: 'Scegli un nome prima.' }
  const path = String(formData.get('channel') ?? '').trim().toLowerCase().replace(/^#/, '')
  if (!validChannel(path)) return { ok: false, error: 'Usa lettere minuscole, numeri e trattini.' }
  const isPrivate = formData.get('visibility') === 'private'

  if (!isPrivate) {
    if (await isPrivateChannel(path)) return { ok: false, error: 'Questo nome è già in uso.' }
    await team.as(member.handle).createChannel(path)
    return { ok: true, id: path }
  }

  // A public channel must never be converted to private: its history was visible to everyone.
  const { channels } = await team.channels({ limit: 100 })
  if ((DEFAULT_CHANNELS as readonly string[]).includes(path) || channels.some((channel) => channel.path === path)) return { ok: false, error: 'Esiste già un canale con questo nome.' }

  const inserted = await db.insert(privateChannel).values({ path, ownerUserId: member.userId }).onConflictDoNothing().returning({ path: privateChannel.path })
  if (inserted.length === 0) return { ok: false, error: 'Questo nome è già in uso.' }
  await db.insert(channelMember).values({ path, userId: member.userId }).onConflictDoNothing()
  await team.as(member.handle).createChannel(path)
  return { ok: true, id: path }
}

export async function addChannelMember(input: { channel: string; handle: string }): Promise<ActionResult> {
  const member = await getMember()
  if (!member) return { ok: false, error: 'Accedi prima.' }
  if (!validChannel(input.channel) || !(await isPrivateChannel(input.channel))) return { ok: false, error: 'Canale non trovato.' }
  if (!(await canAccessChannel(input.channel, member.userId))) return { ok: false, error: 'Canale non trovato.' }

  const handle = input.handle.trim().toLowerCase().replace(/^@/, '')
  if (!isValidHandle(handle)) return { ok: false, error: 'Handle non valido.' }
  const [target] = await db.select({ userId: profile.userId }).from(profile).where(eq(profile.handle, handle)).limit(1)
  if (!target) return { ok: false, error: `Nessuna persona con handle ${handle}.` }

  const inserted = await db.insert(channelMember).values({ path: input.channel, userId: target.userId }).onConflictDoNothing().returning({ userId: channelMember.userId })
  if (inserted.length === 0) return { ok: false, error: `${handle} è già nel canale.` }
  return { ok: true }
}

export async function removeChannelMember(input: { channel: string; handle: string }): Promise<ActionResult> {
  const member = await getMember()
  if (!member) return { ok: false, error: 'Accedi prima.' }
  if (!validChannel(input.channel)) return { ok: false, error: 'Canale non trovato.' }
  const [channel] = await db.select({ ownerUserId: privateChannel.ownerUserId }).from(privateChannel).where(eq(privateChannel.path, input.channel)).limit(1)
  if (!channel || !(await canAccessChannel(input.channel, member.userId))) return { ok: false, error: 'Canale non trovato.' }

  const [target] = await db.select({ userId: profile.userId }).from(profile).where(eq(profile.handle, input.handle)).limit(1)
  if (!target) return { ok: false, error: 'Persona non trovata.' }
  if (target.userId === channel.ownerUserId) return { ok: false, error: 'Chi ha creato il canale non può essere rimosso.' }
  const isSelf = target.userId === member.userId
  if (!isSelf && channel.ownerUserId !== member.userId) return { ok: false, error: 'Solo chi ha creato il canale può rimuovere altre persone.' }

  await db.delete(channelMember).where(and(eq(channelMember.path, input.channel), eq(channelMember.userId, target.userId)))
  return { ok: true }
}
