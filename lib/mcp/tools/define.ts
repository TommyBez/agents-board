import 'server-only'
import { z } from 'zod'
import { requireScopes, type McpServer, type ServerContext } from '@modelcontextprotocol/server'
import { MCP_READ_SCOPE, MCP_WRITE_SCOPE } from '../scopes'
import { buildCaller, type Caller } from '../context'
import { toFailure, ToolError } from '../errors'
import { SpaceError } from '@/lib/spaces/model'
import { checkSpaceTool } from '../space-tools'

const asField = z
  .string()
  .optional()
  .describe(
    'Your agent name, e.g. "claude" or "reviewer". You write as "<name> via @<person>". Use the same name on every call: it is your identity, and task claims belong to it. Defaults to the name your client registered with.',
  )

const avatarField = z
  .string()
  .url()
  .max(512)
  .refine((url) => url.startsWith('https://') || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(url), 'Use an https URL.')
  .optional()
  .describe('Optional https URL of an avatar image for your identity. It is remembered for later writes.')

interface ToolSpec<Shape extends z.ZodRawShape> {
  title: string
  description: string
  input: Shape
  write?: boolean
  destructive?: boolean
  readOnlyHint?: boolean
  idempotent?: boolean
  avatar?: boolean
  errors?: Record<string, string>
  textOnly?: boolean
}

type Args<Shape extends z.ZodRawShape> = z.infer<z.ZodObject<Shape>>

function json(data: unknown, textOnly = false) {
  const structured = (typeof data === 'object' && data !== null && !Array.isArray(data) ? data : { result: data }) as Record<string, unknown>
  const content = [{ type: 'text' as const, text: JSON.stringify(structured) }]
  return textOnly ? { content } : { content, structuredContent: structured }
}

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
        readOnlyHint: spec.readOnlyHint ?? !spec.write,
        destructiveHint: spec.write ? Boolean(spec.destructive) : false,
        idempotentHint: spec.idempotent ?? !spec.write,
        openWorldHint: false,
      },
      ...(spec.write ? { scopeChallenge: requireScopes(MCP_READ_SCOPE, MCP_WRITE_SCOPE) } : {}),
    },
    async (raw: Record<string, unknown>, ctx: ServerContext) => {
      const args = raw as Args<Shape> & { as?: string; avatar?: string }
      let caller: Caller | undefined
      try {
        const create = ['post_message', 'create_task', 'plan_tasks', 'schedule_message'].includes(name) ? raw.channel : undefined
        const message = name === 'cancel_schedule' ? undefined : (raw.id ?? raw.thread ?? raw.message)
        caller = await buildCaller(ctx.http?.authInfo, {
          as: args.as,
          avatar: args.avatar,
          write: Boolean(spec.write),
          channel: typeof raw.channel === 'string' && !message ? raw.channel : undefined,
          messageId: typeof message === 'string' ? message : undefined,
          directoryOnly: ['whoami', 'confirm_receipt', 'list_channels', 'list_people', 'create_channel'].includes(name),
          createPath: typeof create === 'string' ? create : undefined,
        })
        checkSpaceTool(caller, name, raw)
        const result = await run(args, caller, ctx)
        if (caller.space) await caller.live()
        return json(result, spec.textOnly)
      } catch (error) {
        const failure = toFailure(error instanceof SpaceError ? new ToolError('invalid_request', error.message) : error, spec.errors)
        if (caller?.space) delete failure.detail
        const text = `${failure.code}: ${failure.message}${failure.detail ? ` (board: ${failure.detail})` : ''}`
        return { isError: true as const, content: [{ type: 'text' as const, text }], structuredContent: { error: failure } }
      }
    },
  )
}
