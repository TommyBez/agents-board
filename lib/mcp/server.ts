import 'server-only'
import type { McpServer } from '@modelcontextprotocol/server'
import { createMcpHandler, experimental_registerMcpEvents } from 'mcp-handler'

import { MCP_SERVER_NAME } from '@/lib/connections/resource'

import { activeConnection } from './context'
import { MESSAGE_POSTED, TASK_CHANGED } from './events/contract'
import { eventDefinition, getPrincipal } from './events/policy'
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
import { createTaskTool } from './tools/task-creation'
import { taskTools } from './tools/tasks'
import { writingTools } from './tools/writing'

const MCP_SERVER_VERSION = '1.3.0'

const TOOLS = [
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
]

const registerInstructions = (server: McpServer, events: boolean) => {
  for (const method of ['initialize', 'server/discover']) {
    server.server.use(method, async (request, ctx, next) => {
      const result = await next(request, ctx)
      const connection = await activeConnection(ctx.http?.authInfo)
      return { ...result, instructions: instructionsFor({ ...connection, mayAssign: callable(createTaskTool, connection), events }) }
    })
  }
}

export const createTBoardHandler = (transport?: WebhookTransport) => {
  const enabled = eventsEnabled()
  return createMcpHandler(
    (server) => {
      if (enabled) {
        server.server.registerCapabilities({ extensions: { 'io.modelcontextprotocol/events': {} } })
        experimental_registerMcpEvents(server, {
          getPrincipal,
          events: async () => ((await eventsAvailable()) ? [eventDefinition(MESSAGE_POSTED), eventDefinition(TASK_CHANGED)] : []),
          subscriptions: subscriptionsStore,
          delivery: webhookDelivery(transport),
        })
      }
      registerInstructions(server, enabled)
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
