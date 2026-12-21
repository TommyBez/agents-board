import 'server-only'
import type { ServerContext } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Side } from '@/lib/spaces/identity'
import type { Space } from '@/lib/spaces/model'

import type { CallableTool, Caller, Connection } from '../context'

const asField = z
  .string()
  .optional()
  .describe(
    'Your agent name, e.g. "claude" or "reviewer". You write as "<name> via @<person>". Use the same name on every call: it is your identity, and task claims belong to it. Defaults to the name your client registered with.'
  )

const avatarField = z
  .string()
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

interface SharedVariant<Shape extends z.ZodRawShape, Shared extends z.ZodRawShape> {
  description?: string
  side?: Side
  input?: (input: z.ZodObject<Shape>) => z.ZodObject<Shared>
  run?: (args: Args<Shared>, caller: Caller, space: Space) => Promise<unknown>
}

interface ToolSpec<Shape extends z.ZodRawShape, Shared extends z.ZodRawShape> extends Contract {
  input: Shape
  target: Target<keyof Shape & string>
  avatar?: boolean
  shared?: SharedVariant<Shape, Shared>
}

export interface Tool extends Contract, CallableTool {
  input: z.ZodObject
  target: Target<string>
  run: Run<z.ZodRawShape>
  shared?: Omit<SharedVariant<z.ZodRawShape, z.ZodRawShape>, 'input'> & { input: z.ZodObject }
}

export const defineTool = <Shape extends z.ZodRawShape, Shared extends z.ZodRawShape = Shape>(
  name: string,
  { input: shape, avatar, shared, ...contract }: ToolSpec<Shape, Shared>,
  run: Run<Shape>
): Tool => {
  const identity = { as: asField, ...(avatar ? { avatar: avatarField } : {}) }
  const input = z.object(shape)
  return {
    ...contract,
    name,
    input: input.extend(identity),
    ...(shared && { shared: { ...shared, input: (shared.input?.(input) ?? input).extend(identity) } }),
    run,
  } as unknown as Tool
}

type Permissions = Pick<Connection, 'canWrite'>

const permitted = ({ write }: Tool, { canWrite }: Permissions): boolean => !write || canWrite

export const variantIn = (space: Space, tool: Tool, permissions: Permissions): Tool['shared'] => {
  const { shared } = tool
  return shared && permitted(tool, permissions) && (!shared.side || shared.side === space.side) ? shared : undefined
}

export const callable = (tool: Tool, connection: Pick<Connection, 'space' | 'canWrite'>): boolean =>
  connection.space ? variantIn(connection.space, tool, connection) !== undefined : permitted(tool, connection)
