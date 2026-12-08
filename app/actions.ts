'use server'

import { after } from 'next/server'
import { cookies } from 'next/headers'
import { team } from '@/lib/board'
import { findMentionedAgents } from '@/lib/agents'
import { runAgent } from '@/lib/agent-runner'
import { getViewer, isValidHandle, VIEWER_COOKIE } from '@/lib/chat'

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

export async function setHandle(_: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const handle = String(formData.get('handle') ?? '').trim().toLowerCase()
  if (!isValidHandle(handle)) return { ok: false, error: 'Usa 2-24 caratteri: lettere minuscole, numeri, - o _ (non il nome di un agente).' }
  ;(await cookies()).set(VIEWER_COOKIE, handle, { httpOnly: true, sameSite: 'lax', secure: true, maxAge: 60 * 60 * 24 * 365, path: '/' })
  return { ok: true }
}

export async function sendMessage(input: { channel: string; text: string; re?: string; clientId: string }): Promise<ActionResult> {
  const viewer = await getViewer()
  if (!viewer) return { ok: false, error: 'Scegli un nome prima di scrivere.' }
  const text = input.text.trim()
  if (!text || text.length > MAX_TEXT) return { ok: false, error: `Il messaggio deve avere tra 1 e ${MAX_TEXT} caratteri.` }
  if (!validChannel(input.channel)) return { ok: false, error: 'Canale non valido.' }
  if (!/^[\w-]{8,64}$/.test(input.clientId)) return { ok: false, error: 'Richiesta non valida.' }

  const me = team.as(viewer)
  const message = input.re
    ? await me.reply(input.re, { text, id: input.clientId })
    : await me.post(input.channel, { text, id: input.clientId })

  const agents = findMentionedAgents(text)
  if (agents.length > 0) after(() => Promise.all(agents.map((agent) => runAgent(agent, message.id))))

  return { ok: true, id: message.id }
}

export async function toggleReaction(input: { id: string; emoji: string; remove: boolean }): Promise<ActionResult> {
  const viewer = await getViewer()
  if (!viewer) return { ok: false, error: 'Scegli un nome prima di reagire.' }
  if (!ALLOWED_REACTIONS.has(input.emoji)) return { ok: false, error: 'Reazione non supportata.' }
  await team.as(viewer).react(input.id, input.emoji, { remove: input.remove })
  return { ok: true }
}

export async function createChannel(_: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const viewer = await getViewer()
  if (!viewer) return { ok: false, error: 'Scegli un nome prima.' }
  const path = String(formData.get('channel') ?? '').trim().toLowerCase().replace(/^#/, '')
  if (!validChannel(path)) return { ok: false, error: 'Usa lettere minuscole, numeri e trattini.' }
  await team.as(viewer).createChannel(path)
  return { ok: true, id: path }
}
