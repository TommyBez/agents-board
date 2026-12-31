import 'server-only'
import type { ServerContext } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Caller, Connection } from '../context'

const asField = z
  .string()
  .optional()
  .describe(
    'Your agent name, e.g. "claude" or "reviewer". You write as "<name> via @<person>". Use the same name on every call: it is your identity, and task claims belong to it. Defaults to the name your client registered with.'
  )

const spaceField = z
  .string()
  .trim()
  .min(1)
  .optional()
  .describe(
    'Space slug from whoami (e.g. "internal"). Optional when this connection has access to one space; pass it when connected to several spaces.'
  )

const avatarField = z
  .url()
  .max(512)
  .refine((url) => url.startsWith('https://') || /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\//u.test(url), 'Use an https URL.')
  .optional()
  .describe('Optional https URL of an avatar image for your identity. It is remembered for later writes.')

type Args<Shape extends z.ZodRawShape> = z.infer<z.ZodObject<Shape>>
type Run<Shape extends z.ZodRawShape> = (args: Args<Shape>, caller: Caller, ctx: ServerContext) => Promise<unknown>
type Target<Field> = 'directory' | { channel?: Field; message?: Field; createsChannel?: true }

interface Contract {
  title: string
  description: string
  write?: boolean
  destructive?: boolean
  idempotent?: boolean
  errors?: Record<string, string>
  textOnly?: boolean
}

interface ToolSpec<Shape extends z.ZodRawShape> extends Contract {
  input: Shape
  target: Target<keyof Shape & string>
  avatar?: boolean
  connectionFallback?: (connection: Connection) => Promise<unknown>
}

export interface Tool extends Contract {
  name: string
  input: z.ZodObject<z.ZodRawShape>
  target: Target<string>
  run: (args: unknown, caller: Caller, ctx: ServerContext) => Promise<unknown>
  connectionFallback?: (connection: Connection) => Promise<unknown>
}

export const defineTool = <Shape extends z.ZodRawShape>(
  name: string,
  { input: shape, avatar = false, ...contract }: ToolSpec<Shape>,
  run: Run<Shape>
): Tool => {
  const input = z.object(shape)
  return {
    ...contract,
    name,
    input: input.extend({ as: asField, space: spaceField, ...(avatar ? { avatar: avatarField } : {}) }),
    run: async (args, caller, ctx) => await run(input.parse(args), caller, ctx),
  }
}
