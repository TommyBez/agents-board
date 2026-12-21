import 'server-only'
import { isSpecType, requireScopes } from '@modelcontextprotocol/server'
import type { McpServer, Result, ServerContext, Tool as ListedTool } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { MCP_READ_SCOPE, MCP_WRITE_SCOPE } from '@/lib/connections/scopes'

import { activeConnection, buildCaller } from '../context'
import type { CallTarget, Connection } from '../context'
import { toFailure, ToolError } from '../errors'
import { callable, variantIn } from './define'
import type { Tool } from './define'

type CallInput = Record<string, unknown> & { as?: string; avatar?: string }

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
    const { space } = connection
    hideDetail = Boolean(space)
    const variant = space && variantIn(space, tool, connection)
    if (space && !variant) {
      throw new ToolError(
        'forbidden',
        'This action is outside the connection. Sensitive decisions require the designated person in T-Board. See whoami.'
      )
    }
    const input = variant && sharedInput(tool, variant.input, args)
    const caller = await buildCaller(connection, {
      as: args.as,
      avatar: args.avatar,
      write: Boolean(tool.write),
      target: targetOf(tool, args),
      tools: tools.filter((other) => callable(other, connection)),
    })
    if (!space) {
      return json(await tool.run(args, caller, ctx), tool.textOnly)
    }
    const result = variant?.run && input ? await variant.run(input, caller, space) : await tool.run(args, caller, ctx)
    await caller.live()
    return json(result, tool.textOnly)
  } catch (error) {
    const failure = toFailure(error, tool.errors)
    if (hideDetail) {
      delete failure.detail
    }
    const text = `${failure.code}: ${failure.message}${failure.detail === undefined ? '' : ` (board: ${failure.detail})`}`
    return { isError: true as const, content: [{ type: 'text' as const, text }], structuredContent: { error: failure } }
  }
}

const acceptedInput = ({ input, shared }: Tool) => (shared ? shared.input.partial().extend(input.shape) : input)

const listing = (listed: ListedTool, { description, input }: Pick<Tool, 'input'> & { description?: string }) => {
  const inputSchema = { ...z.toJSONSchema(input, { io: 'input' }), type: 'object' as const }
  return { ...listed, description: description ?? listed.description, inputSchema }
}

const offeredTools = (result: Result, tools: readonly Tool[], connection: Connection): Result => {
  if (!Array.isArray(result.tools)) {
    return result
  }
  const { space } = connection
  const listed = new Map(result.tools.filter(isSpecType.Tool).map((tool) => [tool.name, tool]))
  return {
    ...result,
    tools: tools.flatMap((tool) => {
      const entry = listed.get(tool.name)
      const contract = space ? variantIn(space, tool, connection) : tool
      return entry && contract ? [listing(entry, contract)] : []
    }),
  }
}

export const registerTools = (server: McpServer, tools: readonly Tool[]) => {
  for (const tool of tools) {
    const { name, title, description, write = false, readOnlyHint, destructive = false, idempotent } = tool
    server.registerTool(
      name,
      {
        title,
        description,
        inputSchema: acceptedInput(tool),
        annotations: {
          title,
          readOnlyHint: readOnlyHint ?? !write,
          destructiveHint: write && destructive,
          idempotentHint: idempotent ?? !write,
          openWorldHint: false,
        },
        ...(write ? { scopeChallenge: requireScopes(MCP_READ_SCOPE, MCP_WRITE_SCOPE) } : {}),
      },
      async (args: Record<string, unknown>, ctx: ServerContext) => await call(tool, tools, args, ctx)
    )
  }
  server.server.use('tools/list', async (request, ctx, next) => {
    const connection = await activeConnection(ctx.http?.authInfo)
    return offeredTools(await next(request, ctx), tools, connection)
  })
}
