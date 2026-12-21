import 'server-only'
import { requireScopes } from '@modelcontextprotocol/server'
import type { McpServer, ServerContext, Tool as ListedTool } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { MCP_READ_SCOPE, MCP_WRITE_SCOPE } from '@/lib/connections/scopes'

import { activeConnection, buildCaller } from '../context'
import type { CallTarget } from '../context'
import { toFailure, ToolError } from '../errors'
import { callable } from './define'
import type { Tool } from './define'

type CallInput = Record<string, unknown> & { as?: string; avatar?: string }

const json = (data: unknown, textOnly = false) => {
  const structured = (typeof data === 'object' && data !== null && !Array.isArray(data) ? data : { result: data }) as Record<
    string,
    unknown
  >
  const content = [{ type: 'text' as const, text: JSON.stringify(structured) }]
  return textOnly ? { content } : { content, structuredContent: structured }
}

const targetOf = ({ target }: Tool, args: CallInput): CallTarget => {
  if (target === 'directory') {
    return target
  }
  const named = (field?: string) => (field === undefined ? undefined : (args[field] as string | undefined))
  const message = named(target.message)
  if (message) {
    return { message }
  }
  return { channel: named(target.channel), createsChannel: target.createsChannel }
}

const sharedInput = (tool: Tool, args: CallInput) => {
  const { input } = tool.shared!
  const hidden = Object.keys(args).filter((key) => !(key in input.shape) && args[key] !== tool.input.shape[key].safeParse(undefined).data)
  if (hidden.length) {
    throw new ToolError(
      'invalid_request',
      `${tool.name} does not take ${hidden.join(', ')} in a shared space. Check its inputs in tools/list.`
    )
  }
  const { data, error } = input.safeParse(args)
  if (data) {
    return data
  }
  const missing = error!.issues.filter(({ path: [field] }) => args[field as string] === undefined).map(({ path }) => path.join('.'))
  throw new ToolError(
    'invalid_request',
    missing.length
      ? `For this shared space, include ${missing.join(', ')} in ${tool.name}. Check whoami and list_people for the available recipients.`
      : `For this shared space, correct ${tool.name}: ${error!.issues.map(({ path, message }) => `${path.join('.')}: ${message}`).join(' ')}`
  )
}

const call = async (tool: Tool, tools: readonly Tool[], args: CallInput, ctx: ServerContext) => {
  let hideDetail = false
  try {
    const connection = await activeConnection(ctx.http?.authInfo)
    const { space } = connection
    hideDetail = Boolean(space)
    if (space && !callable(tool, connection)) {
      throw new ToolError(
        'forbidden',
        'This action is outside the connection. Sensitive decisions require the designated person in T-Board. See whoami.'
      )
    }
    const shared = space && sharedInput(tool, args)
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
    const result = tool.shared?.run ? await tool.shared.run(shared!, caller, space) : await tool.run(args, caller, ctx)
    await caller.live()
    return json(result, tool.textOnly)
  } catch (error) {
    const failure = toFailure(error, tool.errors)
    if (hideDetail) {
      delete failure.detail
    }
    const text = `${failure.code}: ${failure.message}${failure.detail ? ` (board: ${failure.detail})` : ''}`
    return { isError: true as const, content: [{ type: 'text' as const, text }], structuredContent: { error: failure } }
  }
}

const acceptedInput = ({ input, shared }: Tool) => (shared ? shared.input.partial().extend(input.shape) : input)

const listing = (tool: Tool, listed: ListedTool, isShared: boolean): ListedTool => {
  const { description, input } = isShared ? tool.shared! : tool
  const inputSchema = { type: 'object', ...z.toJSONSchema(input, { io: 'input' }) } as ListedTool['inputSchema']
  return { ...listed, description: description ?? listed.description, inputSchema }
}

export const registerTools = (server: McpServer, tools: readonly Tool[]) => {
  for (const tool of tools) {
    const { name, title, description, write, readOnlyHint, destructive, idempotent } = tool
    server.registerTool(
      name,
      {
        title,
        description,
        inputSchema: acceptedInput(tool),
        annotations: {
          title,
          readOnlyHint: readOnlyHint ?? !write,
          destructiveHint: write ? Boolean(destructive) : false,
          idempotentHint: idempotent ?? !write,
          openWorldHint: false,
        },
        ...(write ? { scopeChallenge: requireScopes(MCP_READ_SCOPE, MCP_WRITE_SCOPE) } : {}),
      },
      (args: Record<string, unknown>, ctx: ServerContext) => call(tool, tools, args, ctx)
    )
  }
  server.server.use('tools/list', async (request, ctx, next) => {
    const connection = await activeConnection(ctx.http?.authInfo)
    const result = await next(request, ctx)
    if (!Array.isArray(result.tools)) {
      return result
    }
    const offered = connection.space ? tools.filter((tool) => callable(tool, connection)) : tools
    const listed = new Map((result.tools as ListedTool[]).map((tool) => [tool.name, tool]))
    return {
      ...result,
      tools: offered.map((tool) => listing(tool, listed.get(tool.name)!, Boolean(connection.space))),
    }
  })
}
