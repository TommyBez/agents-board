'use server'

import { after } from 'next/server'
import { and, eq } from 'drizzle-orm'
import type { MessageView } from '@vercel/board'
import { DEFAULT_CHANNELS, devTaskActor, team } from '@/lib/board'
import { DEV_AGENT, findAgent } from '@/lib/agents'
import { canManageDevTask, isDevTask, mentionsDev } from '@/lib/dev-agent/authority'
import { authorizeDevMessage, nudgeDevAgent, nudgeWaitingDevTasks, retryReadyDevTask, startDevTask, takeTaskFromDev, withdrawDevTask } from '@/lib/dev-agent/dispatch'
import { ASSIGNEE_LABEL, FINISHED_STATES, toChatTask } from '@/lib/tasks'
import { canAccessChannel, channelOfMessage, createPrivateChannel, isArchivedChannel, isPrivateChannel } from '@/lib/channel-access'
import { onChannelAccessRemoved, onChannelArchived } from '@/lib/mcp/revocation'
import { boardChannelExists } from '@/lib/chat'
import { withExactMentions } from '@/lib/people'
import { isValidPersonHandle } from '@/lib/board-actors'
import { getSessionUser } from '@/lib/session'
import { db } from '@/lib/db'
import { archivedChannel, channelMember, privateChannel, profile } from '@/lib/db/schema'

const MAX_TEXT = 4_000
const ALLOWED_REACTIONS = new Set(['thumbs_up', 'eyes', 'white_check_mark', 'rocket', 'thinking_face', 'heart'])

interface ActionResult {
  ok: boolean
  error?: string
  id?: string
}

interface SendResult extends ActionResult {
  /** Handles the message wrote as @handle that named no one on the board: they stay plain text. */
  unresolvedMentions?: string[]
}

const DEV_TASK_ADMIN_ONLY = "Solo l'amministratore può gestire i task di Dev."

function validChannel(channel: string): boolean {
  return /^[a-z0-9][a-z0-9-]{0,31}$/.test(channel)
}

// A person's handle as typed (with or without @), if it follows the handle rule.
function lookupHandle(input: string): string | null {
  const handle = input.trim().toLowerCase().replace(/^@/, '')
  return isValidPersonHandle(handle) ? handle : null
}

async function getMember() {
  const user = await getSessionUser()
  return user?.handle && user.onboarded ? { userId: user.userId, handle: user.handle, isAdmin: user.isAdmin } : null
}

export async function sendMessage(input: { channel: string; text: string; re?: string; clientId: string }): Promise<SendResult> {
  const member = await getMember()
  if (!member) return { ok: false, error: 'Scegli un nome prima di scrivere.' }
  const text = input.text.trim()
  if (!text || text.length > MAX_TEXT) return { ok: false, error: `Il messaggio deve avere tra 1 e ${MAX_TEXT} caratteri.` }
  if (!validChannel(input.channel)) return { ok: false, error: 'Canale non valido.' }
  if (!/^[\w-]{8,64}$/.test(input.clientId)) return { ok: false, error: 'Richiesta non valida.' }

  const targetChannel = input.re ? await channelOfMessage(input.re) : input.channel
  if (!targetChannel || !(await canAccessChannel(targetChannel, member.userId))) return { ok: false, error: 'Canale non trovato.' }

  const me = team.as(member.handle)
  const stored = await withExactMentions(text, member, { privateChannel: (await isPrivateChannel(targetChannel)) ? targetChannel : null })
  const message = input.re
    ? await me.reply(input.re, { text: stored, id: input.clientId })
    : await me.post(targetChannel, { text: stored, id: input.clientId })

  // Only the administrator's messages can wake the developer agent: @dev opens a thread to it, and a
  // reply continues a thread opened that way. Anyone else's @dev stays plain text. The authorization is
  // written here, after the session check, and the agent consumes it once.
  if (member.isAdmin) await authorizeMessage(member.userId, message, targetChannel, text)

  const unresolved = (message.mentions ?? []).filter((mention) => mention.actor === null).map((mention) => mention.written)
  return { ok: true, id: message.id, ...(unresolved.length > 0 ? { unresolvedMentions: [...new Set(unresolved)] } : {}) }
}

async function authorizeMessage(adminUserId: string, message: MessageView, channel: string, text: string): Promise<void> {
  try {
    const record = await authorizeDevMessage({ adminUserId, messageId: message.id, threadId: message.re ?? message.id, channel, mentionsDev: mentionsDev(text) })
    if (record) after(nudgeDevAgent(record.id))
  } catch (error) {
    // The message is posted either way; Dev just doesn't hear about it.
    console.error('[bacheca] dev agent authorization failed:', error)
  }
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
  const thread = await team.thread(id)
  const task = toChatTask(thread.message, thread.replies.length, null)
  return task && thread.message.task ? { ...task, root: thread.message, epoch: thread.message.task.epoch } : null
}

// Dev's tasks are the administrator's alone: whoever else could create, assign, reopen, complete or
// cancel one would decide what the agent with the repository does. Board reserves them natively too:
// a task `for` Dev can be claimed by no one else.
function isDevTaskView(task: { root: MessageView; assignee: { handle: string } | null }): boolean {
  return isDevTask({ labels: task.root.labels, task: task.root.task, assignee: task.assignee })
}

export async function createTask(input: { channel: string; text: string; assignee: string | null; needs: string[] }): Promise<ActionResult> {
  const member = await getMember()
  if (!member) return { ok: false, error: 'Scegli un nome prima.' }
  const text = input.text.trim()
  if (!text || text.length > MAX_TASK_TEXT) return { ok: false, error: `Il task deve avere tra 1 e ${MAX_TASK_TEXT} caratteri.` }
  if (!validChannel(input.channel) || !(await canAccessChannel(input.channel, member.userId))) return { ok: false, error: 'Canale non trovato.' }
  const forDev = input.assignee === DEV_AGENT.handle
  if (forDev && !canManageDevTask(member)) return { ok: false, error: DEV_TASK_ADMIN_ONLY }
  if (input.assignee && !(await isAssignable(input.assignee, member))) return { ok: false, error: 'Assegnatario non valido.' }
  const needs = [...new Set(input.needs)].slice(0, 5)
  for (const id of needs) {
    const dependency = await accessibleTask(id, member.userId)
    if (!dependency || dependency.channel !== input.channel) return { ok: false, error: 'Dipendenza non valida.' }
  }

  try {
    const { task } = await team.as(member.handle).tasks.create(input.channel, {
      text: await withExactMentions(text, member, { privateChannel: (await isPrivateChannel(input.channel)) ? input.channel : null }),
      needs,
      labels: input.assignee ? { [ASSIGNEE_LABEL]: input.assignee } : undefined,
      ...(forDev ? { for: await devTaskActor() } : {}),
    })
    if (forDev) await startDevTask(member.userId, task)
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
  const wasDev = isDevTaskView(task)
  const toDev = input.assignee === DEV_AGENT.handle
  if ((wasDev || toDev) && !canManageDevTask(member)) return { ok: false, error: DEV_TASK_ADMIN_ONLY }
  if (input.assignee && !(await isAssignable(input.assignee, member))) return { ok: false, error: 'Assegnatario non valido.' }
  // A task's text is instructions for whoever claims it: Dev works only on the administrator's own tasks.
  if (toDev && task.createdBy !== member.handle) return { ok: false, error: 'Dev può lavorare solo sui task che hai creato tu.' }
  if (wasDev && toDev) return { ok: true }

  try {
    const me = team.as(member.handle)
    if (toDev) {
      await me.label(task.id, { set: { [ASSIGNEE_LABEL]: DEV_AGENT.handle } })
      await startDevTask(member.userId, await team.tasks.assign(task.id, await devTaskActor()))
      return { ok: true }
    }
    if (wasDev) await takeTaskFromDev(task.id, `Riassegnato da @${member.handle}.`)
    await (input.assignee ? me.label(task.id, { set: { [ASSIGNEE_LABEL]: input.assignee } }) : me.label(task.id, { unset: [ASSIGNEE_LABEL] }))
    return { ok: true }
  } catch (error) {
    return taskError(error)
  }
}

export async function completeTask(input: { id: string; result: string }): Promise<ActionResult> {
  const member = await getMember()
  if (!member) return { ok: false, error: 'Accedi prima.' }
  const result = input.result.trim().slice(0, MAX_RESULT)
  const task = await accessibleTask(input.id, member.userId)
  if (!task) return { ok: false, error: 'Task non trovato.' }
  const devTask = isDevTaskView(task)
  if (devTask && !canManageDevTask(member)) return { ok: false, error: DEV_TASK_ADMIN_ONLY }

  try {
    if (devTask) {
      // The administrator closes it by hand: Dev must not start it after all, and Board lets only the
      // actor a task is for claim it, so the reservation goes first. A claim Dev holds still refuses.
      if (task.state === 'claimed') return { ok: false, error: TASK_ERRORS.task_claimed }
      await withdrawDevTask(task.id, `Completato a mano da @${member.handle}.`)
      await team.tasks.assign(task.id, null)
    }
    const claim = await team.as(member.handle).tasks.claim(task.id, { lease: 60 })
    await claim.complete(result || `Fatto da @${member.handle}.`)
  } catch (error) {
    return taskError(error)
  }
  // Dev's tasks waiting on this one may be ready now: only records the administrator wrote are nudged.
  after(nudgeWaitingDevTasks(task.channel).catch((error: unknown) => console.error('[bacheca] dev agent nudge failed:', error)))
  return { ok: true }
}

export async function cancelTask(input: { id: string }): Promise<ActionResult> {
  const member = await getMember()
  if (!member) return { ok: false, error: 'Accedi prima.' }
  const task = await accessibleTask(input.id, member.userId)
  if (!task) return { ok: false, error: 'Task non trovato.' }
  const devTask = isDevTaskView(task)
  if (devTask && !canManageDevTask(member)) return { ok: false, error: DEV_TASK_ADMIN_ONLY }
  if (!devTask && task.createdBy !== member.handle) return { ok: false, error: 'Solo chi ha creato il task può annullarlo.' }
  try {
    if (devTask) await withdrawDevTask(task.id, `Annullato da @${member.handle}.`)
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
  const devTask = isDevTaskView(task)
  if (devTask && !canManageDevTask(member)) return { ok: false, error: DEV_TASK_ADMIN_ONLY }
  // A Dev task left ready with no delivery (a send that gave up or a process that stopped after the
  // claim) is started again as it is now.
  if (devTask && task.state === 'ready') {
    await retryReadyDevTask(member.userId, task.root)
    return { ok: true }
  }
  if (task.state !== 'failed') return { ok: false, error: 'Si possono riaprire solo i task falliti.' }
  try {
    const reopened = await team.tasks.reopen(task.id)
    // A new authorization for the task as it is now: the one Dev used before stays spent.
    if (devTask) await startDevTask(member.userId, reopened)
  } catch (error) {
    return taskError(error)
  }
  return { ok: true }
}

export async function createChannel(_: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const member = await getMember()
  if (!member) return { ok: false, error: 'Scegli un nome prima.' }
  const path = String(formData.get('channel') ?? '').trim().toLowerCase().replace(/^#/, '')
  if (!validChannel(path)) return { ok: false, error: 'Usa lettere minuscole, numeri e trattini.' }
  const isPrivate = formData.get('visibility') === 'private'
  if (await isArchivedChannel(path)) return { ok: false, error: 'Questo nome è di un canale archiviato.' }

  if (!isPrivate) {
    if (await isPrivateChannel(path)) return { ok: false, error: 'Questo nome è già in uso.' }
    const { created } = await team.as(member.handle).createChannel(path)
    // Made private by someone else in between: its members' channel, not a public one.
    if (!created && (await isPrivateChannel(path))) return { ok: false, error: 'Questo nome è già in uso.' }
    return { ok: true, id: path }
  }

  // A public channel must never be converted to private: its history was visible to everyone.
  if ((DEFAULT_CHANNELS as readonly string[]).includes(path)) return { ok: false, error: 'Esiste già un canale con questo nome.' }
  const outcome = await createPrivateChannel({
    path,
    ownerUserId: member.userId,
    boardExists: boardChannelExists,
    createOnBoard: (channel) => team.as(member.handle).createChannel(channel),
  })
  if (outcome === 'exists') return { ok: false, error: 'Esiste già un canale con questo nome.' }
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
  // Their agents' schedules in the channel stop with their access.
  await onChannelAccessRemoved(input.channel, target.userId)
  return { ok: true }
}

// The channel every visit opens on and the seed writes in: never archived.
const HOME_CHANNEL = 'generale'

/** Archives a channel (administrator only): Board can't delete one, so the app hides it and refuses reads and writes in it. */
export async function archiveChannel(input: { channel: string }): Promise<ActionResult> {
  const member = await getMember()
  if (!member?.isAdmin) return { ok: false, error: "Solo l'amministratore può archiviare i canali." }
  if (!validChannel(input.channel)) return { ok: false, error: 'Canale non trovato.' }
  if (input.channel === HOME_CHANNEL) return { ok: false, error: `#${HOME_CHANNEL} non si può archiviare.` }
  await db.insert(archivedChannel).values({ path: input.channel, archivedBy: member.userId }).onConflictDoNothing()
  // Reads and writes check the archive; what was already scheduled on Board has to be stopped here.
  await onChannelArchived(input.channel)
  return { ok: true }
}

/** Makes an archived channel visible and usable again (administrator only). */
export async function restoreChannel(input: { channel: string }): Promise<ActionResult> {
  const member = await getMember()
  if (!member?.isAdmin) return { ok: false, error: "Solo l'amministratore può ripristinare i canali." }
  if (!validChannel(input.channel)) return { ok: false, error: 'Canale non trovato.' }
  const restored = await db.delete(archivedChannel).where(eq(archivedChannel.path, input.channel)).returning({ path: archivedChannel.path })
  return restored.length > 0 ? { ok: true } : { ok: false, error: 'Questo canale non è archiviato.' }
}
