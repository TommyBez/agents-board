import type { Board, MessageView, ScheduleView } from '@vercel/board'
import { eq } from 'drizzle-orm'

import { handleOf, scheduleAuthor } from '../../lib/board/actors'
import { mentionsAsHandles } from '../../lib/board/mention-text'
import { channelMembership, isReadable } from '../../lib/channels/visibility'
import type { ReadableChannel } from '../../lib/channels/visibility'
import { devWorksIn } from '../../lib/dev-agent/identity'
import { idempotentMessageId } from '../../lib/inputs'
import { currentTask } from '../../lib/tasks/state'
import { adminFacts, isAdminAuthor, isDevAuthor } from './admin'
import type { AdminFacts } from './admin'
import { devClient } from './board'
import { database } from './db'
import { adminTurn } from './session'
import type { CallerLike, Turn } from './session'

interface ToolCall {
  readonly callId: string
  readonly session: { readonly id: string; readonly auth: { readonly current: CallerLike | null } }
}

export interface Workspace {
  turn: Turn
  facts: AdminFacts
  dev: Board
  postId: string
  channels: ReadonlyMap<string, ReadableChannel>
}

export const openWorkspace = async ({ callId, session }: ToolCall): Promise<Workspace> => {
  const [facts, db, dev] = await Promise.all([adminFacts(), database(), devClient()])
  const { turn, adminUserId } = adminTurn(session.auth.current, facts)
  const rows = await db
    .select({ path: channelMembership.path, visibility: channelMembership.visibility })
    .from(channelMembership)
    .where(eq(channelMembership.userId, adminUserId))
  const readable = rows.filter(({ visibility }) => isReadable(visibility))
  return {
    turn,
    facts,
    dev,
    postId: idempotentMessageId(session.id, callId),
    channels: new Map(readable.map(({ path, visibility }) => [path, { path, isPrivate: visibility === 'private' }])),
  }
}

export const readableChannelIn = ({ channels }: Workspace, path: string): ReadableChannel => {
  const channel = channels.get(path)
  if (!channel) {
    throw new Error(`#${path} non esiste o l'amministratore non può leggerlo.`)
  }
  return channel
}

export const writableChannelIn = (workspace: Workspace, path: string): ReadableChannel => {
  const channel = readableChannelIn(workspace, path)
  if (!devWorksIn(path)) {
    throw new Error('Negli spazi dei clienti puoi solo leggere.')
  }
  return channel
}

export const threadIn = async (workspace: Workspace, id: string, range: { after?: string; limit: number }) => {
  const view = await workspace.dev.thread(id, range)
  readableChannelIn(workspace, view.message.channel)
  return view
}

const roleOf = (author: MessageView['by'], facts: AdminFacts) => {
  if (isAdminAuthor(author, facts)) {
    return 'administrator'
  }
  return isDevAuthor(author, facts) ? 'dev' : 'other'
}

export const seenTask = (root: MessageView) => {
  const { task } = currentTask(root)
  return task ? { state: task.state, for: task.for, needs: task.needs, result: task.result, reason: task.reason } : null
}

export const seenMessage = (message: MessageView, facts: AdminFacts) => {
  const role = roleOf(message.by, facts)
  return {
    id: message.id,
    author: handleOf(message),
    role,
    trusted: role !== 'other',
    createdAt: message.createdAt,
    text: message.deleted ? '' : mentionsAsHandles(message.text),
  }
}

export const seenSchedule = (schedule: ScheduleView) => ({
  id: schedule.id,
  channel: schedule.channel,
  thread: schedule.re,
  author: scheduleAuthor(schedule),
  text: mentionsAsHandles(schedule.text),
  next: schedule.next,
  every: schedule.every,
  until: schedule.until,
  times: schedule.times,
  sent: schedule.sent,
})
