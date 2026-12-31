import type { Board, MessageView, ScheduleView } from '@vercel/board'
import { inArray } from 'drizzle-orm'
import { z } from 'zod'

import { findAdministrator } from '../../lib/accounts/status'
import { DEV_PROFILE } from '../../lib/agents'
import { handleOf, scheduleAuthor } from '../../lib/board/actors'
import { boardPrincipal, isProfileAuthor } from '../../lib/board/connection'
import { asBoardError } from '../../lib/board/errors'
import { permissionGroups, write, writeIn } from '../../lib/board/grants'
import { mentionsAsHandles } from '../../lib/board/mention-text'
import { channelMembership } from '../../lib/channels/visibility'
import { channelSchema, idempotentMessageId } from '../../lib/inputs'
import { giversOf } from '../../lib/spaces/internal-agents'
import { currentTask } from '../../lib/tasks/state'
import { devClient } from './board'
import { database } from './db'
import { admittedTurn } from './session'
import type { CallerLike, Turn } from './session'
import { devChannelColumns } from './standing'
import type { DevChannel } from './standing'

interface ToolCall {
  readonly callId: string
  readonly session: { readonly id: string; readonly auth: { readonly current: CallerLike | null } }
}

export interface Workspace {
  turn: Turn
  principal: string
  dev: (channel: DevChannel) => Board
  boards: Board[]
  postId: string
  channels: ReadonlyMap<string, DevChannel>
}

export const openWorkspace = async ({ callId, session }: ToolCall): Promise<Workspace> => {
  const turn = admittedTurn(session.auth.current)
  const [db, dev] = await Promise.all([database(), devClient()])
  const [principal, administrator] = await Promise.all([boardPrincipal(dev), findAdministrator(db)])
  const readers = [turn.giver.userId, ...(administrator ? [administrator.id] : [])]
  const channels = await db.select(devChannelColumns).from(channelMembership).where(inArray(channelMembership.userId, readers))
  const visible = new Map(channels.map((channel) => [channel.path, channel]))
  return {
    turn,
    principal,
    dev: (channel) => writeIn(dev, DEV_PROFILE, channel.path),
    boards: Array.from(permissionGroups(visible.keys(), write), (can) => dev.as(DEV_PROFILE, { can })),
    postId: idempotentMessageId(session.id, callId),
    channels: visible,
  }
}

export const placeInput = {
  channel: channelSchema.describe('The channel name, without #.'),
  space: z
    .string()
    .optional()
    .describe(
      'The channel’s space, as board__channels shows it. Only valid together with `channel`; without it, the space of the thread you are working on.'
    ),
}

export const placeOf = ({ space, name }: DevChannel) => ({ space, channel: name })

export const readableChannelIn = ({ channels }: Workspace, path: string): DevChannel => {
  const channel = channels.get(path)
  if (!channel) {
    throw new Error('This thread does not exist or you cannot read it.')
  }
  return channel
}

export const channelNamed = (workspace: Workspace, { space, channel: name }: { space?: string; channel: string }): DevChannel => {
  const slug = space ?? readableChannelIn(workspace, workspace.turn.channel).space
  const channel = [...workspace.channels.values()].find((item) => item.space === slug && item.name === name)
  if (!channel) {
    throw new Error(`#${name} does not exist in this space or you cannot read it.`)
  }
  return channel
}

export const findInBoards = async <T>(boards: Board[], lookup: (board: Board) => Promise<T>): Promise<T> => {
  const [first, ...rest] = boards
  try {
    return await lookup(first)
  } catch (error) {
    if (!rest.length || asBoardError(error)?.status !== 404) {
      throw error
    }
    return await findInBoards(rest, lookup)
  }
}

export const unreadableThread = (error: unknown): never => {
  if (asBoardError(error)?.status === 404) {
    throw new Error('This thread does not exist or you cannot read it.', { cause: error })
  }
  throw error
}

export const threadIn = async (workspace: Workspace, id: string, range: { after?: string; limit: number }) => {
  const view = await findInBoards(workspace.boards, async (board) => await board.thread(id, range)).catch(unreadableThread)
  return { ...view, channel: readableChannelIn(workspace, view.message.channel) }
}

type Role = 'you' | 'gives_work' | 'other'

export const rolesIn = async ({ principal }: Workspace, { organizationId }: DevChannel): Promise<(message: MessageView) => Role> => {
  const givers = await giversOf(await database(), DEV_PROFILE, organizationId)
  return ({ by }) => {
    if (isProfileAuthor(by, principal, DEV_PROFILE)) {
      return 'you'
    }
    return givers.some(({ handle }) => isProfileAuthor(by, principal, handle)) ? 'gives_work' : 'other'
  }
}

export const seenTask = (root: MessageView) => {
  const { task } = currentTask(root)
  return task ? { state: task.state, for: task.for, needs: task.needs, result: task.result, reason: task.reason } : null
}

export const seenMessage = (message: MessageView) => ({
  id: message.id,
  author: handleOf(message),
  createdAt: message.createdAt,
  text: message.deleted ? '' : mentionsAsHandles(message.text),
})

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
