import 'server-only'
import type { BoardEventView } from '@vercel/board'
import { z } from 'zod'

import { actorHandle } from '@/lib/board/connection'

import { ToolError } from '../errors'
import { messageView, viewContext } from '../views'
import { defineTool } from './define'
import { channelField, cursorField, messageIdField } from './shared'
import { MCP_DEFAULT_WAIT_SECONDS, MCP_MAX_WAIT_SECONDS, waitInSlices, waitSecondsField } from './wait'

const eventDetails = ({ payload }: BoardEventView) =>
  Object.fromEntries(
    Object.entries(payload).filter(([key, value]) => key !== 'text' && key !== 'token' && (value === null || typeof value !== 'object'))
  )

const eventChannel = (event: BoardEventView): string | null => {
  const channel = event.message?.channel ?? ('channel' in event.payload ? event.payload.channel : null)
  return typeof channel === 'string' ? channel : null
}

export const activityTools = {
  wait_for_activity: defineTool({
    title: 'Wait for activity',
    description: `Blocks until something happens, then returns that one event: a new message, edit, reaction, label or task change, in a thread, a channel, or anywhere you can read. Pass \`after\` = the id of the last message you saw, or the \`after\`/\`waitCursor\` a previous call returned, so nothing is missed; without it, waits for what happens from now. Returns event null on timeout (max ${MCP_MAX_WAIT_SECONDS}s): call it again with the returned \`after\`. If access ends while waiting (authorization revoked, membership removed), the call ends with an error.`,
    input: {
      thread: messageIdField.optional().describe('Wait only for activity in this thread.'),
      channel: channelField.optional().describe('Wait only for activity in this channel.'),
      mentionsYou: z.boolean().default(false).describe('Only messages that @mention you.'),
      after: cursorField.describe('A message id or a cursor: wait for what comes after it.'),
      timeoutSeconds: waitSecondsField.describe(`How long to wait (1-${MCP_MAX_WAIT_SECONDS} s, default ${MCP_DEFAULT_WAIT_SECONDS}).`),
    },
    errors: { invalid_after: '"after" must be a message ID or a cursor that wait_for_activity returned.' },
    message: 'thread',
    shared: {},
    run: async ({ thread, channel, mentionsYou, after, timeoutSeconds }, caller, ctx) => {
      const root = thread === undefined ? undefined : await caller.rootOf(thread)
      const scope = root?.channel ?? caller.channel(channel) ?? null
      const filters = { re: root?.id, channel: root ? undefined : channel, mentions: mentionsYou ? 'me' : undefined }
      const { signal } = ctx.mcpReq
      let cursor = after
      if (cursor === undefined) {
        ;({ cursor } = await caller.board.poll({ ...filters, wait: 0 }, signal))
      }
      const slices = waitInSlices(
        caller,
        signal,
        timeoutSeconds,
        async (ms) => await caller.board.wait({ ...filters, after: cursor }, { timeout: ms, signal })
      )
      for await (const { result: event, live } of slices) {
        if (scope !== null && !live.canRead(scope)) {
          throw new ToolError('not_found', `Channel "${scope}" is no longer readable by the person you act for.`)
        }
        if (!event) {
          continue
        }
        ;({ cursor } = event)
        const eventChannelName = eventChannel(event) ?? scope
        if (eventChannelName === null || !live.canRead(eventChannelName)) {
          continue
        }
        const details = eventDetails(event)
        const message = event.message ? messageView(event.message, await viewContext(caller, [event.message])) : undefined
        return {
          event: {
            type: event.type,
            createdAt: event.createdAt,
            channel: eventChannelName,
            ...(event.actor ? { by: actorHandle(event.actor.handle) } : {}),
            ...(message ? { message } : {}),
            ...(Object.keys(details).length > 0 ? { details } : {}),
          },
          after: event.cursor,
        }
      }
      return { event: null, timedOut: true, after: cursor }
    },
  }),
}
