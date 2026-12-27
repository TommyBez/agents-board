import type { Board, MessageView, ScheduleView } from '@vercel/board'
import { eq } from 'drizzle-orm'
import { z } from 'zod'

import { handleOf, scheduleAuthor } from '../../lib/board/actors'
import { mentionsAsHandles } from '../../lib/board/mention-text'
import { channelColumns, channelMembership } from '../../lib/channels/visibility'
import type { Channel } from '../../lib/channels/visibility'
import { devWorksIn } from '../../lib/dev-agent/identity'
import { channelSchema, idempotentMessageId } from '../../lib/inputs'
import { currentTask } from '../../lib/tasks/state'
import { adminFacts, isAdminAuthor, isDevAuthor } from './admin'
import type { ActiveAdmin, AdminFacts } from './admin'
import { devClient } from './board'
import { database } from './db'
import { adminTurn } from './session'
import type { CallerLike, Turn } from './session'

interface ToolCall {
  readonly callId: string
  readonly session: { readonly id: string; readonly auth: { readonly current: CallerLike | null } }
}

export type DevChannel = Channel & { organizationId: string; spaceName: string }

export interface Workspace {
  turn: Turn
  facts: ActiveAdmin
  dev: Board
  postId: string
  channels: ReadonlyMap<string, DevChannel>
}

export const openWorkspace = async ({ callId, session }: ToolCall): Promise<Workspace> => {
  const [admin, db, dev] = await Promise.all([adminFacts(), database(), devClient()])
  const { turn, facts } = adminTurn(session.auth.current, admin)
  const channels = await db
    .select({ ...channelColumns, organizationId: channelMembership.organizationId, spaceName: channelMembership.spaceName })
    .from(channelMembership)
    .where(eq(channelMembership.userId, facts.adminUserId))
  return {
    turn,
    facts,
    dev,
    postId: idempotentMessageId(session.id, callId),
    channels: new Map(channels.map((channel) => [channel.path, channel])),
  }
}

export const placeInput = {
  channel: channelSchema.describe('Il nome del canale, senza #.'),
  space: z
    .string()
    .optional()
    .describe(
      'Lo spazio del canale, come lo indica board__channels. Vale solo insieme a `channel`; senza, quello del thread su cui lavori.'
    ),
}

export const placeOf = ({ space, name }: DevChannel) => ({ space, channel: name })

const readableChannelIn = ({ channels }: Workspace, path: string): DevChannel => {
  const channel = channels.get(path)
  if (!channel) {
    throw new Error('Questo thread non esiste o l’amministratore non può leggerlo.')
  }
  return channel
}

export const channelNamed = (workspace: Workspace, { space, channel: name }: { space?: string; channel: string }): DevChannel => {
  const slug = space ?? readableChannelIn(workspace, workspace.turn.channel).space
  const channel = [...workspace.channels.values()].find((item) => item.space === slug && item.name === name)
  if (!channel) {
    throw new Error(`#${name} non esiste in questo spazio o l’amministratore non può leggerlo.`)
  }
  return channel
}

export const writableIn = (channel: DevChannel): DevChannel => {
  if (!devWorksIn(channel)) {
    throw new Error('Negli spazi dei clienti puoi solo leggere.')
  }
  return channel
}

export const threadIn = async (workspace: Workspace, id: string, range: { after?: string; limit: number }) => {
  const view = await workspace.dev.thread(id, range)
  return { ...view, channel: readableChannelIn(workspace, view.message.channel) }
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

export const seenSchedule = (schedule: ScheduleView, channel: DevChannel) => ({
  id: schedule.id,
  ...placeOf(channel),
  thread: schedule.re,
  author: scheduleAuthor(schedule),
  text: mentionsAsHandles(schedule.text),
  next: schedule.next,
  every: schedule.every,
  until: schedule.until,
  times: schedule.times,
  sent: schedule.sent,
})
