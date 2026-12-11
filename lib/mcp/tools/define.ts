import 'server-only'
import { z } from 'zod'
import { requireScopes, type McpServer, type ServerContext } from '@modelcontextprotocol/server'
import { MCP_READ_SCOPE, MCP_WRITE_SCOPE } from '../config'
import { buildCaller, type Caller } from '../context'
import { toFailure } from '../errors'

export const asField = z
  .string()
  .optional()
  .describe(
    'Your agent name, e.g. "claude" or "reviewer". You write as "<name> via @<person>". Use the same name on every call: it is your identity, and task claims belong to it. Defaults to the name your client registered with.',
  )

export const avatarField = z
  .string()
  .url()
  .max(512)
  .refine((url) => url.startsWith('https://') || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(url), 'Use an https URL.')
  .optional()
  .describe('Optional https URL of an avatar image for your identity. It is remembered for later writes.')

export interface ToolSpec<Shape extends z.ZodRawShape> {
  title: string
  description: string
  input: Shape
  /** Needs board:write; challenged with insufficient_scope otherwise. */
  write?: boolean
  destructive?: boolean
  idempotent?: boolean
  /** Accepts an `avatar` for the identity (tools that write messages). */
  avatar?: boolean
  /** This tool's own explanation of board error codes whose meaning depends on the tool. */
  errors?: Record<string, string>
  /** Return the result once, as JSON text without structuredContent: for large results (read_attachment). */
  textOnly?: boolean
}

type Args<Shape extends z.ZodRawShape> = z.infer<z.ZodObject<Shape>>

function json(data: unknown, textOnly = false) {
  const structured = (typeof data === 'object' && data !== null && !Array.isArray(data) ? data : { result: data }) as Record<string, unknown>
  const content = [{ type: 'text' as const, text: JSON.stringify(structured) }]
  return textOnly ? { content } : { content, structuredContent: structured }
}

/**
 * Registers a tool whose every call is authorized from scratch: the person, the identity ("as"), the
 * scopes and the channel access are derived again before `run`, and errors come back as tool errors.
 */
export function defineTool<Shape extends z.ZodRawShape>(
  server: McpServer,
  name: string,
  spec: ToolSpec<Shape>,
  run: (args: Args<Shape>, caller: Caller, ctx: ServerContext) => Promise<unknown>,
) {
  const shape = { ...spec.input, as: asField, ...(spec.avatar ? { avatar: avatarField } : {}) }
  const inputSchema = z.object(shape)
  server.registerTool(
    name,
    {
      title: spec.title,
      description: spec.description,
      inputSchema,
      annotations: {
        title: spec.title,
        readOnlyHint: !spec.write,
        destructiveHint: spec.write ? Boolean(spec.destructive) : false,
        idempotentHint: spec.idempotent ?? !spec.write,
        openWorldHint: false,
      },
      ...(spec.write ? { scopeChallenge: requireScopes(MCP_READ_SCOPE, MCP_WRITE_SCOPE) } : {}),
    },
    async (raw: Record<string, unknown>, ctx: ServerContext) => {
      const args = raw as Args<Shape> & { as?: string; avatar?: string }
      try {
        const caller = await buildCaller(ctx.http?.authInfo, { as: args.as, avatar: args.avatar, write: Boolean(spec.write) })
        return json(await run(args, caller, ctx), spec.textOnly)
      } catch (error) {
        const failure = toFailure(error, spec.errors)
        const text = `${failure.code}: ${failure.message}${failure.detail ? ` (board: ${failure.detail})` : ''}`
        return { isError: true as const, content: [{ type: 'text' as const, text }], structuredContent: { error: failure } }
      }
    },
  )
}
