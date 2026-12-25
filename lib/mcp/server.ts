import 'server-only'
import type { McpServer } from '@modelcontextprotocol/server'
import { createMcpHandler, experimental_registerMcpEvents } from 'mcp-handler'
import { z } from 'zod'

import { MCP_SERVER_NAME } from '@/lib/connections/resource'
import { messageIdSchema } from '@/lib/inputs'

import { handoffBrief, inspectTaskBrief, inspectWorkBrief, sharedHandoffBrief } from './briefs'
import { activeConnection } from './context'
import { eventDefinitions, getPrincipal } from './events/policy'
import { eventsAvailable, eventsEnabled } from './events/source'
import { subscriptionsStore } from './events/store'
import { webhookDelivery } from './events/webhook'
import type { WebhookTransport } from './events/webhook'
import { AGENT_NAME_PATTERN } from './identity'
import { instructionsFor } from './instructions'
import { activityTools } from './tools/activity'
import { briefingTools } from './tools/briefing'
import { callable } from './tools/define'
import { directoryTools } from './tools/directory'
import { inboxTools } from './tools/inbox'
import { readingTools } from './tools/reading'
import { registerTools } from './tools/register'
import { scheduleTools } from './tools/schedules'
import { searchTools } from './tools/search'
import { taskCreationTools } from './tools/task-creation'
import { taskTools } from './tools/tasks'
import { writingTools } from './tools/writing'

const MCP_SERVER_VERSION = '1.3.0'

const TOOLS = Object.entries({
  ...briefingTools,
  ...directoryTools,
  ...readingTools,
  ...searchTools,
  ...activityTools,
  ...inboxTools,
  ...writingTools,
  ...scheduleTools,
  ...taskTools,
}).map(([name, tool]) => ({ name, ...tool }))

const agent = z.string().regex(AGENT_NAME_PATTERN).optional().describe('Stable agent name for this connection.')
const id = messageIdSchema.describe('Task or message ID in T-Board.')

const prompt = (text: string) => ({ messages: [{ role: 'user' as const, content: { type: 'text' as const, text } }] })

const registerPrompts = (server: McpServer) => {
  server.registerPrompt(
    'my_work',
    {
      title: 'Il mio lavoro',
      description: 'Read-only triage of your leases, decisions, ready tasks and inbox with links to the threads.',
      argsSchema: z.object({ as: agent }),
    },
    ({ as }) => prompt(inspectWorkBrief(as))
  )

  server.registerPrompt(
    'inspect_task',
    {
      title: 'Contesto di un task',
      description: 'Recover a single handoff and predecessor outcomes without taking the task.',
      argsSchema: z.object({ id, as: agent }),
    },
    (args) => prompt(inspectTaskBrief(args.id, args.as))
  )

  server.registerPrompt(
    'prepare_handoff',
    {
      title: 'Piano dalla conversazione',
      description: 'Draft a handoff for this conversation using only eligible recipients. No changes until requested.',
      argsSchema: z.object({ id, as: agent }),
    },
    async (args, ctx) => {
      const connection = await activeConnection(ctx.http?.authInfo)
      if (!connection.space) {
        return prompt(handoffBrief(args.id, args.as))
      }
      return prompt(sharedHandoffBrief(args.id, callable(taskCreationTools.create_task, connection), args.as))
    }
  )
}

export const createTBoardHandler = (transport?: WebhookTransport) => {
  const events = eventsEnabled()
  return createMcpHandler(
    (server) => {
      if (events) {
        server.server.registerCapabilities({ extensions: { 'io.modelcontextprotocol/events': {} } })
        experimental_registerMcpEvents(server, {
          getPrincipal,
          events: async () => ((await eventsAvailable()) ? eventDefinitions : []),
          subscriptions: subscriptionsStore,
          delivery: webhookDelivery(transport),
        })
      }
      for (const method of ['initialize', 'server/discover']) {
        server.server.use(method, async (request, ctx, next) => {
          const connection = await activeConnection(ctx.http?.authInfo)
          const instructions = instructionsFor({ ...connection, mayAssign: callable(taskCreationTools.create_task, connection), events })
          return { ...(await next(request, ctx)), instructions }
        })
      }
      registerPrompts(server)
      registerTools(server, TOOLS)
    },
    {
      serverInfo: { name: MCP_SERVER_NAME, version: MCP_SERVER_VERSION },
      maxSubscriptions: 0,
    }
  )
}

export const mcpHandler = createTBoardHandler()
