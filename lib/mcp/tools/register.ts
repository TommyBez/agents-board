import 'server-only'
import { requireScopes } from '@modelcontextprotocol/server'
import type { McpServer, ServerContext } from '@modelcontextprotocol/server'

import { MCP_READ_SCOPE, MCP_WRITE_SCOPE } from '@/lib/connections/scopes'

import { activeConnection, buildCaller } from '../context'
import type { CallTarget } from '../context'
import { toFailure } from '../errors'
import type { Tool } from './define'

type CallInput = Record<string, unknown> & { as?: string; avatar?: string; space?: string }

const isRecord = (data: unknown): data is Record<string, unknown> => typeof data === 'object' && data !== null && !Array.isArray(data)

const json = (data: unknown, textOnly = false) => {
  const structured = isRecord(data) ? data : { result: data }
  const content = [{ type: 'text' as const, text: JSON.stringify(structured) }]
  return textOnly ? { content } : { content, structuredContent: structured }
}

const targetOf = ({ target }: Tool, args: CallInput): CallTarget => {
  if (target === 'directory') {
    return target
  }
  const named = (field?: string) => {
    const value = field === undefined ? undefined : args[field]
    return typeof value === 'string' ? value : undefined
  }
  const message = named(target.message)
  if (message !== undefined) {
    return { message }
  }
  return { channel: named(target.channel), createsChannel: target.createsChannel }
}

const call = async (tool: Tool, args: CallInput, ctx: ServerContext) => {
  try {
    const connection = await activeConnection(ctx.http?.authInfo)
    if (tool.connectionFallback && args.space === undefined && connection.spaces.length > 1) {
      return json(await tool.connectionFallback(connection), tool.textOnly)
    }
    const caller = await buildCaller(connection, {
      as: args.as,
      avatar: args.avatar,
      space: args.space,
      write: Boolean(tool.write),
      target: targetOf(tool, args),
    })
    return json(await tool.run(args, caller, ctx), tool.textOnly)
  } catch (error) {
    const failure = toFailure(error, tool.errors)
    const text = `${failure.code}: ${failure.message}${failure.detail === undefined ? '' : ` (board: ${failure.detail})`}`
    return { isError: true as const, content: [{ type: 'text' as const, text }], structuredContent: { error: failure } }
  }
}

export const registerTools = (server: McpServer, tools: readonly Tool[]) => {
  for (const tool of tools) {
    const { name, title, description, input, write = false, destructive = false, idempotent } = tool
    server.registerTool(
      name,
      {
        title,
        description,
        inputSchema: input,
        annotations: {
          title,
          readOnlyHint: !write,
          destructiveHint: write && destructive,
          idempotentHint: idempotent ?? !write,
          openWorldHint: false,
        },
        ...(write ? { scopeChallenge: requireScopes(MCP_READ_SCOPE, MCP_WRITE_SCOPE) } : {}),
      },
      async (args: Record<string, unknown>, ctx: ServerContext) => await call(tool, args, ctx)
    )
  }
}
