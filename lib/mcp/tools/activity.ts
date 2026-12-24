import 'server-only'
import type { BoardEventView } from '@vercel/board'
import { z } from 'zod'

import { actorHandle } from '@/lib/board/connection'

import { ToolError } from '../errors'
import { messageView, viewContext } from '../views'
import { defineTool } from './define'
import { channelField, cursorField, messageIdField } from './shared'
import { MCP_DEFAULT_WAIT_SECONDS, MCP_MAX_WAIT_SECONDS, waitInSlices, waitSecondsField } from './wait'

type Scalar = string | number | boolean | null

const HIDDEN_FIELDS = new Set(['text', 'token', 'channel'])

const isScalar = (value: unknown): value is Scalar => value === null || ['string', 'number', 'boolean'].includes(typeof value)

const eventPayload = (payload: unknown): Record<string, Scalar> | undefined => {
  if (typeof payload !== 'object' || payload === null) {
    return undefined
  }
  const fields = Object.entries(payload).filter(
    (entry: [string, unknown]): entry is [string, Scalar] => !HIDDEN_FIELDS.has(entry[0]) && isScalar(entry[1])
  )
  return fields.length > 0 ? Object.fromEntries(fields) : undefined
}

const eventChannel = (event: BoardEventView): string | null => {
  const channel = event.message?.channel ?? ('channel' in event.payload ? event.payload.channel : null)
  return typeof channel === 'string' ? channel : null
}

export const activityTools = [
  defineTool(
    'wait_for_activity',
    {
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
      target: { channel: 'channel', message: 'thread' },
      shared: {},
    },
    async ({ thread, channel, mentionsYou, after, timeoutSeconds }, caller, ctx) => {
      const filters: { re?: string; channel?: string; mentions?: string } = {}
      let scope: string | null = null
      if (thread !== undefined) {
        const root = await caller.rootOf(thread)
        scope = root.channel
        filters.re = root.id
      } else if (channel !== undefined) {
        scope = caller.channel(channel)
        filters.channel = scope
      }
      if (mentionsYou) {
        filters.mentions = 'me'
      }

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
          throw new ToolError('not_found', `Channel "${caller.access.at(scope).name}" is no longer readable by the person you act for.`)
        }
        if (!event) {
          continue
        }
        ;({ cursor } = event)
        const path = eventChannel(event) ?? scope
        if (path === null || !live.canRead(path)) {
          continue
        }
        const details = eventPayload(event.payload)
        const message = event.message ? messageView(event.message, await viewContext(caller, [event.message])) : undefined
        return {
          event: {
            type: event.type,
            createdAt: event.createdAt,
            channel: live.at(path).name,
            ...(event.actor ? { by: actorHandle(event.actor.handle) } : {}),
            ...(message ? { message } : {}),
            ...(details ? { details } : {}),
          },
          after: event.cursor,
        }
      }
      return { event: null, timedOut: true, after: cursor }
    }
  ),
]
