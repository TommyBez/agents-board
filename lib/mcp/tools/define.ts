import 'server-only'
import type { ServerContext } from '@modelcontextprotocol/server'
import { z } from 'zod'

import { isShared } from '@/lib/spaces/identity'

import type { CallableTool, Caller, Connection } from '../context'

const asField = z
  .string()
  .optional()
  .describe(
    'Your agent name, e.g. "claude" or "reviewer". You write as "<name> via @<person>". Use the same name on every call: it is your identity, and task claims belong to it. Defaults to the name your client registered with.'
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

interface Contract extends Pick<CallableTool, 'capabilities'> {
  title: string
  description: string
  write?: boolean
  destructive?: boolean
  readOnlyHint?: boolean
  idempotent?: boolean
  errors?: Record<string, string>
  textOnly?: boolean
}

interface SharedContract {
  description?: string
}

interface SharedVariant<Shape extends z.ZodRawShape, Shared extends z.ZodRawShape> extends SharedContract {
  input?: (input: z.ZodObject<Shape>) => z.ZodObject<Shared>
}

interface ToolSpec<Shape extends z.ZodRawShape, Shared extends z.ZodRawShape> extends Contract {
  input: Shape
  target: Target<keyof Shape & string>
  avatar?: boolean
  shared?: SharedVariant<Shape, Shared>
}

export interface Tool extends Contract, CallableTool {
  input: z.ZodObject<z.ZodRawShape>
  target: Target<string>
  run: (args: unknown, caller: Caller, ctx: ServerContext) => Promise<unknown>
  shared?: SharedContract & { input: z.ZodObject<z.ZodRawShape> }
}

export const defineTool = <Shape extends z.ZodRawShape, Shared extends z.ZodRawShape = Shape>(
  name: string,
  { input: shape, avatar = false, shared, ...contract }: ToolSpec<Shape, Shared>,
  run: Run<Shape>
): Tool => {
  const identity = { as: asField, ...(avatar ? { avatar: avatarField } : {}) }
  const input = z.object(shape)
  return {
    ...contract,
    name,
    input: input.extend(identity),
    shared: shared && { ...shared, input: (shared.input?.(input) ?? input).extend(identity) },
    run: async (args, caller, ctx) => await run(input.parse(args), caller, ctx),
  }
}

type Permissions = Pick<Connection, 'canWrite'>

const permitted = ({ write }: Tool, { canWrite }: Permissions): boolean => write !== true || canWrite

export const sharedVariant = (tool: Tool, permissions: Permissions): Tool['shared'] =>
  permitted(tool, permissions) ? tool.shared : undefined

export const callable = (tool: Tool, connection: Pick<Connection, 'space' | 'canWrite'>): boolean =>
  isShared(connection.space) ? sharedVariant(tool, connection) !== undefined : permitted(tool, connection)
