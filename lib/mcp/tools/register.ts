import 'server-only'
import { requireScopes } from '@modelcontextprotocol/server'
import type { McpServer, ServerContext } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { MCP_READ_SCOPE, MCP_WRITE_SCOPE } from '@/lib/connections/scopes'

import { activeConnection, buildCaller } from '../context'
import type { CallInput } from '../context'
import { toFailure, ToolError } from '../errors'
import { variantIn } from './define'
import type { Tool } from './define'

const sharedInput = (tool: Tool, input: Tool['input'], args: CallInput) => {
  const hidden = Object.keys(args).filter(
    (key) => !(key in input.shape) && args[key] !== z.safeParse(tool.input.shape[key], undefined).data
  )
  if (hidden.length) {
    throw new ToolError(
      'invalid_request',
      `${tool.name} does not take ${hidden.join(', ')} in a shared space. Check its inputs in tools/list.`
    )
  }
  const parsed = input.safeParse(args)
  if (parsed.success) {
    return parsed.data
  }
  const { issues } = parsed.error
  const missing = issues.filter(({ path: [field] }) => args[String(field)] === undefined).map(({ path }) => path.join('.'))
  throw new ToolError(
    'invalid_request',
    missing.length
      ? `For this shared space, include ${missing.join(', ')} in ${tool.name}. Check whoami and list_people for the available recipients.`
      : `For this shared space, correct ${tool.name}: ${issues.map(({ path, message }) => `${path.join('.')}: ${message}`).join(' ')}`
  )
}

const call = async (tool: Tool, tools: readonly Tool[], args: CallInput, ctx: ServerContext) => {
  let hideDetail = false
  try {
    const connection = await activeConnection(ctx.http?.authInfo)
    hideDetail = Boolean(connection.space)
    const variant = variantIn(tool, connection)
    if (connection.space && !variant) {
      throw new ToolError(
        'forbidden',
        'This action is outside the connection. Sensitive decisions require the designated person in T-Board. See whoami.'
      )
    }
    const input = connection.space && variant ? sharedInput(tool, variant.input, args) : args
    const caller = await buildCaller(connection, tool, args, tools)
    const { space } = connection
    const result = space && variant?.run ? await variant.run(input, caller, space) : await tool.run(args, caller, ctx)
    if (space) {
      await caller.live()
    }
    const content = [{ type: 'text' as const, text: JSON.stringify(result) }]
    return tool.textOnly === true ? { content } : { content, structuredContent: result }
  } catch (error) {
    const failure = toFailure(error, tool.errors)
    if (hideDetail) {
      delete failure.detail
    }
    const text = `${failure.code}: ${failure.message}${failure.detail === undefined ? '' : ` (board: ${failure.detail})`}`
    return { isError: true as const, content: [{ type: 'text' as const, text }], structuredContent: { error: failure } }
  }
}

const annotationsOf = ({ title, write = false, readOnlyHint = !write, destructive = false, idempotent = !write }: Tool) => ({
  title,
  readOnlyHint,
  destructiveHint: write && destructive,
  idempotentHint: idempotent,
  openWorldHint: false,
})

export const registerTools = (server: McpServer, tools: readonly Tool[]) => {
  for (const tool of tools) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.shared ? tool.shared.input.partial().extend(tool.input.shape) : tool.input,
        annotations: annotationsOf(tool),
        ...(tool.write === true ? { scopeChallenge: requireScopes(MCP_READ_SCOPE, MCP_WRITE_SCOPE) } : {}),
      },
      async (args: Record<string, unknown>, ctx: ServerContext) => await call(tool, tools, args, ctx)
    )
  }
  server.server.use('tools/list', async (request, ctx, next) => {
    const connection = await activeConnection(ctx.http?.authInfo)
    const offered = tools.flatMap((tool) => {
      const contract = connection.space ? variantIn(tool, connection) : tool
      if (!contract) {
        return []
      }
      const { name, title } = tool
      const inputSchema = { ...z.toJSONSchema(contract.input, { io: 'input' }), type: 'object' as const }
      return [{ name, title, description: contract.description ?? tool.description, inputSchema, annotations: annotationsOf(tool) }]
    })
    return { ...(await next(request, ctx)), tools: offered }
  })
}
