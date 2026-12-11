import 'server-only'
import { z } from 'zod'
import type { BoardEventView } from '@vercel/board'
import type { McpServer } from '@modelcontextprotocol/server'
import { actorHandle } from '@/lib/board/actors'
import { MCP_DEFAULT_WAIT_SECONDS, MCP_MAX_WAIT_SECONDS } from '../config'
import { ToolError } from '../errors'
import { messageView, viewContext } from '../views'
import { channelField, cursorField, messageIdField } from './shared'
import { defineTool } from './define'

const WAIT_SLICE_MS = 20_000

function eventPayload(payload: unknown): Record<string, string | number | boolean | null> | undefined {
  if (typeof payload !== 'object' || payload === null) return undefined
  const fields = Object.entries(payload).filter(
    ([key, value]) => key !== 'text' && key !== 'token' && (value === null || ['string', 'number', 'boolean'].includes(typeof value)),
  ) as [string, string | number | boolean | null][]
  return fields.length > 0 ? Object.fromEntries(fields) : undefined
}

function eventChannel(event: BoardEventView): string | null {
  const channel = event.message?.channel ?? ('channel' in event.payload ? event.payload.channel : null)
  return typeof channel === 'string' ? channel : null
}

export function registerActivityTool(server: McpServer) {
  defineTool(
    server,
    'wait_for_activity',
    {
      title: 'Wait for activity',
      description: `Blocks until something happens, then returns that one event: a new message, edit, reaction, label or task change, in a thread, a channel, or anywhere you can read. Pass \`after\` = the id of the last message you saw, or the \`after\`/\`waitCursor\` a previous call returned, so nothing is missed; without it, waits for what happens from now. Returns event null on timeout (max ${MCP_MAX_WAIT_SECONDS}s): call it again with the returned \`after\`. If access ends while waiting (authorization revoked, membership removed), the call ends with an error.`,
      input: {
        thread: messageIdField.optional().describe('Wait only for activity in this thread.'),
        channel: channelField.optional().describe('Wait only for activity in this channel.'),
        mentionsYou: z.boolean().default(false).describe('Only messages that @mention you.'),
        after: cursorField.describe('A message id or a cursor: wait for what comes after it.'),
        timeoutSeconds: z.number().int().min(1).max(MCP_MAX_WAIT_SECONDS).default(MCP_DEFAULT_WAIT_SECONDS).describe(`How long to wait (1-${MCP_MAX_WAIT_SECONDS} s, default ${MCP_DEFAULT_WAIT_SECONDS}).`),
      },
    },
    async ({ thread, channel, mentionsYou, after, timeoutSeconds }, caller, ctx) => {
      const filters: { re?: string; channel?: string; mentions?: string } = {}
      let scope: string | null = null
      if (thread) {
        const root = await caller.rootOf(thread)
        scope = root.channel
        filters.re = root.id
      } else if (channel) scope = filters.channel = caller.channel(channel)
      if (mentionsYou) filters.mentions = 'me'

      // A member can lose a grant or leave a channel while Board is waiting for activity.
      const deadline = Date.now() + timeoutSeconds * 1000
      const { signal } = ctx.mcpReq
      // An omitted cursor means "now" on every Board wait. Capture it only once across slices.
      let cursor = after ?? (await caller.board.poll({ ...filters, wait: 0 }, signal)).cursor
      for (;;) {
        const remaining = deadline - Date.now()
        if (remaining < 500) return { event: null, timedOut: true, after: cursor }
        const event = await caller.board.wait({ ...filters, after: cursor }, { timeout: Math.min(remaining, WAIT_SLICE_MS), signal })
        if (signal.aborted) throw new ToolError('cancelled', 'The caller cancelled the wait.')
        await caller.revalidate()
        if (scope && !(await caller.canReadNow(scope))) {
          throw new ToolError('not_found', `Channel "${scope}" is no longer readable by the person you act for.`)
        }
        if (!event) continue
        cursor = event.cursor
        // The board matched the filter, so an event that names no channel is in the scope waited on.
        const eventChannelName = eventChannel(event) ?? scope
        if (!eventChannelName || (eventChannelName !== scope && !(await caller.canReadNow(eventChannelName)))) continue
        const details = eventPayload(event.payload)
        const message = event.message ? messageView(event.message, await viewContext(caller, [event.message])) : undefined
        return {
          event: {
            type: event.type,
            createdAt: event.createdAt,
            channel: eventChannelName,
            ...(event.actor ? { by: actorHandle(event.actor.handle) } : {}),
            ...(message ? { message } : {}),
            ...(details ? { details } : {}),
          },
          after: event.cursor,
        }
      }
    },
  )
}
