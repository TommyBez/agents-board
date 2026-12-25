import 'server-only'
import type { ServerContext } from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { Side } from '@/lib/spaces/identity'
import type { Space } from '@/lib/spaces/model'
import type { TaskCapabilities } from '@/lib/tasks/policy'

import type { Caller, Connection } from '../context'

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

interface Contract {
  title: string
  description: string
  message?: string | null
  directory?: boolean
  createsChannel?: boolean
  capabilities?: readonly (keyof TaskCapabilities)[]
  write?: boolean
  destructive?: boolean
  readOnlyHint?: boolean
  idempotent?: boolean
  errors?: Record<string, string>
  textOnly?: boolean
}

interface SharedContract {
  description?: string
  side?: Side
  run?: (args: unknown, caller: Caller, space: Space) => Promise<unknown>
}

interface ToolSpec<Shape extends z.ZodRawShape> extends Contract {
  input: Shape
  message?: (keyof Shape & string) | null
  avatar?: boolean
  run: (args: z.infer<z.ZodObject<Shape>>, caller: Caller, ctx: ServerContext) => Promise<unknown>
  shared?: SharedContract & { input?: (input: z.ZodObject<Shape>) => z.ZodObject }
}

export interface Tool extends Contract {
  name: string
  input: z.ZodObject
  run: (args: unknown, caller: Caller, ctx: ServerContext) => Promise<unknown>
  shared?: SharedContract & { input: z.ZodObject }
}

export const defineTool = <Shape extends z.ZodRawShape>({ input: shape, avatar = false, run, shared, ...contract }: ToolSpec<Shape>) => {
  const identity = { as: asField, ...(avatar ? { avatar: avatarField } : {}) }
  const input = z.object(shape)
  return {
    ...contract,
    input: input.extend(identity),
    run: async (args: unknown, caller: Caller, ctx: ServerContext) => await run(input.parse(args), caller, ctx),
    shared: shared && { ...shared, input: (shared.input?.(input) ?? input).extend(identity) },
  }
}

export type Audience = Pick<Connection, 'space' | 'canWrite'>

const permitted = ({ write }: Contract, { canWrite }: Audience): boolean => write !== true || canWrite

export const variantIn = (tool: Omit<Tool, 'name'>, audience: Audience): Tool['shared'] => {
  const { shared } = tool
  return shared && permitted(tool, audience) && (!shared.side || shared.side === audience.space?.side) ? shared : undefined
}

export const callable = (tool: Omit<Tool, 'name'>, audience: Audience): boolean =>
  audience.space ? variantIn(tool, audience) !== undefined : permitted(tool, audience)
