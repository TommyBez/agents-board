import type { MessageView, ScheduleView } from '@vercel/board'
import { eq } from 'drizzle-orm'
import type { ToolContext } from 'eve/tools'

import { handleOf, scheduleAuthor } from '../../lib/board/actors'
import { mentionsAsHandles } from '../../lib/board/mention-text'
import { isInternalChannel } from '../../lib/channels/policy'
import { channelMembership, isReadable } from '../../lib/channels/visibility'
import type { ReadableChannel } from '../../lib/channels/visibility'
import { idempotentMessageId } from '../../lib/inputs'
import { currentTask } from '../../lib/tasks/state'
import { adminFacts, roleOf } from './admin'
import type { AdminFacts } from './admin'
import { devClient } from './board'
import { database } from './db'
import { ADMIN_ONLY, authorizedTurn, isAdminCaller } from './session'

export const openWorkspace = async ({ callId, session }: ToolContext) => {
  const [facts, db, dev] = await Promise.all([adminFacts(), database(), devClient()])
  const turn = authorizedTurn(session.auth.current)
  if (!turn || !isAdminCaller(session.auth.current, facts)) {
    throw new Error(ADMIN_ONLY)
  }
  const rows = await db
    .select({ path: channelMembership.path, visibility: channelMembership.visibility })
    .from(channelMembership)
    .where(eq(channelMembership.userId, facts.adminUserId))
  const readable = rows.filter(({ visibility }) => isReadable(visibility))
  return {
    turn,
    facts,
    dev,
    postId: idempotentMessageId(session.id, callId),
    channels: new Map<string, ReadableChannel>(
      readable.map(({ path, visibility }) => [path, { path, isPrivate: visibility === 'private' }])
    ),
  }
}

export type Workspace = Awaited<ReturnType<typeof openWorkspace>>

export const readableChannelIn = ({ channels }: Workspace, path: string): ReadableChannel => {
  const channel = channels.get(path)
  if (!channel) {
    throw new Error(`#${path} non esiste o l'amministratore non può leggerlo.`)
  }
  return channel
}

export const writableChannelIn = (workspace: Workspace, path: string): ReadableChannel => {
  const channel = readableChannelIn(workspace, path)
  if (!isInternalChannel(path)) {
    throw new Error('Negli spazi dei clienti puoi solo leggere.')
  }
  return channel
}

export const threadIn = async (workspace: Workspace, id: string, { after, limit = 1 }: { after?: string; limit?: number } = {}) => {
  const view = await workspace.dev.thread(id, { after, limit })
  readableChannelIn(workspace, view.message.channel)
  return view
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
