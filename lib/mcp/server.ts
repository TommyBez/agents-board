import 'server-only'
import { createMcpHandler, experimental_registerMcpEvents } from 'mcp-handler'

import { MCP_SERVER_NAME } from '@/lib/connections/resource'

import { activeConnection } from './context'
import { eventDefinitions, getPrincipal } from './events/policy'
import { eventsAvailable, eventsEnabled } from './events/source'
import { subscriptionsStore } from './events/store'
import { webhookDelivery } from './events/webhook'
import type { WebhookTransport } from './events/webhook'
import { instructionsFor } from './instructions'
import { registerPrompts } from './prompts'
import { activityTools } from './tools/activity'
import { briefingTools } from './tools/briefing'
import { callable } from './tools/define'
import { directoryTools } from './tools/directory'
import { inboxTools } from './tools/inbox'
import { projectTools } from './tools/projects'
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
  ...projectTools,
}).map(([name, tool]) => ({ name, ...tool }))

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
