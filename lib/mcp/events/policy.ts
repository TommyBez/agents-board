import 'server-only'
import type { AuthInfo } from '@modelcontextprotocol/server'
import type { ExperimentalMcpEventDefinition } from 'mcp-handler'
import { z } from 'zod'
import { readableRoot } from '@/lib/board/threads'
import { CHANNEL_PATTERN } from '@/lib/channels/policy'
import { channelVisibility, isReadable } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import { TASK_STATES } from '@/lib/tasks/policy'
import { boardGrant } from '../clients'
import { MCP_READ_SCOPE, MCP_RESOURCE_URL } from '../config'
import type { McpAuthExtra } from '../context'
import { checkGrant } from '../grant'
import { loadMember } from '../member'
import { eventsEnabled, MESSAGE_POSTED, TASK_CHANGED, workspaceId } from './source'

const principalSchema = z.strictObject({
  workspace: z.string(),
  resource: z.string(),
  userId: z.string(),
  clientId: z.string(),
  consentId: z.string(),
  authorizedAt: z.number().int(),
})

export function eventOwner(principal: string) {
  const owner = principalSchema.parse(JSON.parse(principal))
  if (owner.resource !== MCP_RESOURCE_URL || owner.workspace !== workspaceId()) throw new Error('Invalid event workspace')
  return owner
}

// Refreshing a JWT keeps the same principal. Reauthorizing the application does not.
export async function getPrincipal(auth: AuthInfo) {
  const { token } = auth.extra as Partial<McpAuthExtra>
  if (!eventsEnabled() || !token || !auth.scopes.includes(MCP_READ_SCOPE) || token.clientId !== auth.clientId)
    throw new Error('Missing event authorization')
  const grant = await checkGrant(token)
  if (!grant.ok || !grant.member.onboarded) throw new Error('Missing event authorization')
  return JSON.stringify({
    workspace: workspaceId(),
    resource: MCP_RESOURCE_URL,
    userId: token.userId,
    clientId: token.clientId,
    consentId: grant.consentId,
    authorizedAt: grant.authorizedAt.getTime(),
  })
}

export async function currentOwner(principal: string) {
  const owner = eventOwner(principal)
  const [member, grant] = await Promise.all([loadMember(owner.userId), boardGrant(owner.userId, owner.clientId)])
  if (
    !member.ok ||
    !member.member.onboarded ||
    !grant ||
    owner.consentId !== grant.consentId ||
    owner.authorizedAt !== grant.updatedAt.getTime()
  )
    return null
  return owner
}

const messageId = z.string().regex(/^[\w-]{1,128}$/)
const channel = z.string().regex(CHANNEL_PATTERN)
const scope = {
  channel: channel.optional().describe('Exact channel without #. Omit for all readable channels.'),
  thread_id: messageId.optional().describe('Root or reply ID. A reply is resolved to the thread root.'),
}
const state = z.enum(TASK_STATES)
const postFilters = z
  .strictObject({ ...scope, roots_only: z.boolean().optional().describe('Only new threads. Omit thread_id.') })
  .refine((args) => !(args.thread_id && args.roots_only))
const taskFilters = z.strictObject({ ...scope, state: state.optional().describe('Task state after the change, such as ready.') })

const common = {
  change_id: z.string().min(1).max(256),
  channel_name: channel,
  thread_id: messageId.describe('Root message ID in Bacheca.'),
  message_id: messageId.describe('Pass this ID to read_thread.'),
  created_at: z.number().int().nonnegative().describe('Event time in Unix milliseconds.'),
}
const postPointer = z.strictObject({ ...common, is_root: z.boolean() })
export const taskChange = z.enum([
  'task.created', 'task.assigned', 'task.needs_changed', 'task.ready', 'task.claimed',
  'task.released', 'task.expired', 'task.completed', 'task.failed', 'task.blocked',
  'task.unblocked', 'task.canceled', 'task.reopened',
])
const taskPointer = z.strictObject({ ...common, state, kind: taskChange })
export type EventPointer = z.infer<typeof postPointer> | z.infer<typeof taskPointer>
type Filters = z.infer<typeof postFilters> & z.infer<typeof taskFilters>

export function parseFilters(name: string, args: unknown): Filters {
  if (name === MESSAGE_POSTED) return postFilters.parse(args)
  if (name === TASK_CHANGED) return taskFilters.parse(args)
  throw new Error('Unsupported event')
}

export function eventDefinition(name: string, pointer?: EventPointer): ExperimentalMcpEventDefinition {
  if (name !== MESSAGE_POSTED && name !== TASK_CHANGED) throw new Error('Unsupported event')
  const post = name === MESSAGE_POSTED
  return {
    name,
    description: post
      ? 'New messages and replies. Use read_thread with message_id for the content.'
      : 'Task changes, including assignment and dependency readiness. Read the current task before acting.',
    inputSchema: post ? postFilters : taskFilters,
    payloadSchema: post ? postPointer : taskPointer,
    async authorize(args, { principal, signal }) {
      const owner = await currentOwner(principal)
      if (!owner || signal.aborted) return false
      const filter = parseFilters(name, args)
      if (pointer) {
        if (filter.channel && pointer.channel_name !== filter.channel) return false
        if (filter.roots_only && !('is_root' in pointer && pointer.is_root)) return false
        if (filter.state && !('state' in pointer && pointer.state === filter.state)) return false
      }
      const path = pointer?.channel_name ?? filter.channel
      if (path && !isReadable(await channelVisibility(pool, path, owner.userId))) return false
      if (filter.thread_id) {
        const root = await readableRoot(filter.thread_id, owner.userId)
        if (!root || (path && root.channel !== path) || (pointer && root.id !== pointer.thread_id)) return false
      }
      return true
    },
  }
}
