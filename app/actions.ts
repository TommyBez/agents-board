'use server'

import { after } from 'next/server'
import { and, eq } from 'drizzle-orm'
import { DEFAULT_CHANNELS, team } from '@/lib/board'
import { findAgent, findMentionedAgents } from '@/lib/agents'
import { runAgent, runAgentTask, startUnblockedTasks } from '@/lib/agent-runner'
import { ASSIGNEE_LABEL, FINISHED_STATES, readTask } from '@/lib/tasks'
import { isClaimableHandle } from '@/lib/chat'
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

// Shape check only, for looking up existing handles (older ones may predate the current rules).
function lookupHandle(input: string): string | null {
  const handle = input.trim().toLowerCase().replace(/^@/, '')
  return /^[a-z0-9][a-z0-9_-]{0,31}$/.test(handle) ? handle : null
}

async function getMember() {
  const user = await getSessionUser()
  return user?.handle && user.onboarded ? { userId: user.userId, handle: user.handle, isAdmin: user.isAdmin } : null
}

export async function claimHandle(_: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const user = await getSessionUser()
  if (!user) return { ok: false, error: 'Accedi prima di scegliere un handle.' }
  if (user.handle) return { ok: false, error: 'Hai già un handle.' }
  const handle = String(formData.get('handle') ?? '').trim().toLowerCase()
  if (!(await isClaimableHandle(handle))) return { ok: false, error: 'Usa 2-24 caratteri: lettere minuscole, numeri e trattini, iniziando con una lettera (non un nome riservato).' }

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

  const agents = findMentionedAgents(text, member)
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

const MAX_TASK_TEXT = 1_000
const MAX_RESULT = 500

const TASK_ERRORS: Record<string, string> = {
  task_claimed: 'Qualcuno ci sta già lavorando.',
  task_waiting: 'Questo task aspetta ancora altri task.',
  task_finished: 'Il task è già chiuso.',
  task_blocked: 'Il task è bloccato.',
}

function taskError(error: unknown): ActionResult {
  const code = typeof error === 'object' && error && 'code' in error ? String(error.code) : ''
  console.error('[bacheca] task action failed:', error)
  return { ok: false, error: TASK_ERRORS[code] ?? 'Operazione non riuscita, riprova.' }
}

// People, plus the built-in agents this member may use (none, unless they are the admin).
async function isAssignable(input: string, member: { isAdmin: boolean }): Promise<boolean> {
  if (findAgent(input, member)) return true
  const handle = lookupHandle(input)
  if (!handle || handle !== input) return false
  const [found] = await db.select({ handle: profile.handle }).from(profile).where(eq(profile.handle, handle)).limit(1)
  return Boolean(found)
}

async function accessibleTask(id: string, userId: string) {
  if (!/^[\w-]{1,64}$/.test(id)) return null
  const channel = await channelOfMessage(id)
  if (!channel || !(await canAccessChannel(channel, userId))) return null
  return readTask(id)
}

export async function createTask(input: { channel: string; text: string; assignee: string | null; needs: string[] }): Promise<ActionResult> {
  const member = await getMember()
  if (!member) return { ok: false, error: 'Scegli un nome prima.' }
  const text = input.text.trim()
  if (!text || text.length > MAX_TASK_TEXT) return { ok: false, error: `Il task deve avere tra 1 e ${MAX_TASK_TEXT} caratteri.` }
  if (!validChannel(input.channel) || !(await canAccessChannel(input.channel, member.userId))) return { ok: false, error: 'Canale non trovato.' }
  if (input.assignee && !(await isAssignable(input.assignee, member))) return { ok: false, error: 'Assegnatario non valido.' }
  const needs = [...new Set(input.needs)].slice(0, 5)
  for (const id of needs) {
    const dependency = await accessibleTask(id, member.userId)
    if (!dependency || dependency.channel !== input.channel) return { ok: false, error: 'Dipendenza non valida.' }
  }

  try {
    const { task } = await team.as(member.handle).tasks.create(input.channel, {
      text,
      needs,
      labels: input.assignee ? { [ASSIGNEE_LABEL]: input.assignee } : undefined,
    })
    const agent = input.assignee ? findAgent(input.assignee, member) : undefined
    if (agent && task.task?.state === 'ready') after(() => runAgentTask(agent, task.id))
    return { ok: true, id: task.id }
  } catch (error) {
    return taskError(error)
  }
}

export async function assignTask(input: { id: string; assignee: string | null }): Promise<ActionResult> {
  const member = await getMember()
  if (!member) return { ok: false, error: 'Accedi prima.' }
  const task = await accessibleTask(input.id, member.userId)
  if (!task) return { ok: false, error: 'Task non trovato.' }
  if (FINISHED_STATES.has(task.state)) return { ok: false, error: TASK_ERRORS.task_finished }
  if (task.state === 'claimed') return { ok: false, error: TASK_ERRORS.task_claimed }
  if (input.assignee && !(await isAssignable(input.assignee, member))) return { ok: false, error: 'Assegnatario non valido.' }

  const me = team.as(member.handle)
  await (input.assignee ? me.label(task.id, { set: { [ASSIGNEE_LABEL]: input.assignee } }) : me.label(task.id, { unset: [ASSIGNEE_LABEL] }))
  const agent = input.assignee ? findAgent(input.assignee, member) : undefined
  if (agent && task.state === 'ready') after(() => runAgentTask(agent, task.id))
  return { ok: true }
}

export async function completeTask(input: { id: string; result: string }): Promise<ActionResult> {
  const member = await getMember()
  if (!member) return { ok: false, error: 'Accedi prima.' }
  const result = input.result.trim().slice(0, MAX_RESULT)
  const task = await accessibleTask(input.id, member.userId)
  if (!task) return { ok: false, error: 'Task non trovato.' }

  try {
    const claim = await team.as(member.handle).tasks.claim(task.id, { lease: 60 })
    await claim.complete(result || `Fatto da @${member.handle}.`)
  } catch (error) {
    return taskError(error)
  }
  after(() => startUnblockedTasks(task.channel, task.id))
  return { ok: true }
}

export async function cancelTask(input: { id: string }): Promise<ActionResult> {
  const member = await getMember()
  if (!member) return { ok: false, error: 'Accedi prima.' }
  const task = await accessibleTask(input.id, member.userId)
  if (!task) return { ok: false, error: 'Task non trovato.' }
  if (task.createdBy !== member.handle) return { ok: false, error: 'Solo chi ha creato il task può annullarlo.' }
  try {
    await team.tasks.cancel(task.id, `Annullato da @${member.handle}.`)
    return { ok: true }
  } catch (error) {
    return taskError(error)
  }
}

export async function retryTask(input: { id: string }): Promise<ActionResult> {
  const member = await getMember()
  if (!member) return { ok: false, error: 'Accedi prima.' }
  const task = await accessibleTask(input.id, member.userId)
  if (!task) return { ok: false, error: 'Task non trovato.' }
  if (task.state !== 'failed') return { ok: false, error: 'Si possono riaprire solo i task falliti.' }
  try {
    await team.tasks.reopen(task.id)
  } catch (error) {
    return taskError(error)
  }
  const agent = task.assignee ? findAgent(task.assignee.handle, member) : undefined
  if (agent) after(() => runAgentTask(agent, task.id))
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

  const handle = lookupHandle(input.handle)
  if (!handle) return { ok: false, error: 'Handle non valido.' }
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

  const handle = lookupHandle(input.handle)
  const [target] = handle ? await db.select({ userId: profile.userId }).from(profile).where(eq(profile.handle, handle)).limit(1) : []
  if (!target) return { ok: false, error: 'Persona non trovata.' }
  if (target.userId === channel.ownerUserId) return { ok: false, error: 'Chi ha creato il canale non può essere rimosso.' }
  const isSelf = target.userId === member.userId
  if (!isSelf && channel.ownerUserId !== member.userId) return { ok: false, error: 'Solo chi ha creato il canale può rimuovere altre persone.' }

  await db.delete(channelMember).where(and(eq(channelMember.path, input.channel), eq(channelMember.userId, target.userId)))
  return { ok: true }
}
