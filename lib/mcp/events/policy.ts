import 'server-only'
import type { AuthInfo } from '@modelcontextprotocol/server'
import type { ExperimentalMcpEventDefinition } from 'mcp-handler'
import { z } from 'zod'
import { readableRoot } from '@/lib/board/threads'
import { CHANNEL_PATTERN } from '@/lib/channels/policy'
import { channelVisibility, isReadable } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import { boardGrant } from '../clients'
import { MCP_READ_SCOPE, MCP_RESOURCE_URL } from '../config'
import type { McpAuthExtra } from '../context'
import { checkGrant } from '../grant'
import { loadMember } from '../member'
import { eventConfig, MESSAGE_POSTED } from './source'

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
  if (owner.resource !== MCP_RESOURCE_URL || owner.workspace !== eventConfig()?.key) throw new Error('Invalid event workspace')
  return owner
}

// Refreshing a JWT keeps the same principal. Reauthorizing the application does not.
export async function getPrincipal(auth: AuthInfo) {
  const { token } = auth.extra as Partial<McpAuthExtra>
  const config = eventConfig()
  if (!config || !token || !auth.scopes.includes(MCP_READ_SCOPE) || token.clientId !== auth.clientId)
    throw new Error('Missing event authorization')
  const grant = await checkGrant(token)
  if (!grant.ok || !grant.member.onboarded) throw new Error('Missing event authorization')
  return JSON.stringify({
    workspace: config.key,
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
export const eventFilters = z
  .strictObject({
    channel: channel.optional().describe('Exact channel name without #. Omit for all readable channels.'),
    thread_id: messageId.optional().describe('Root or reply message ID in the thread to follow. Omit roots_only.'),
    roots_only: z.boolean().optional().describe('Only new threads. Omit thread_id.'),
  })
  .refine((args) => !(args.thread_id && args.roots_only))

export const messagePointer = z.strictObject({
  change_id: z.string().min(1).max(256),
  channel_name: channel,
  thread_id: messageId.describe('Root message ID in Bacheca.'),
  message_id: messageId.describe('Pass this ID to read_thread.'),
  is_root: z.boolean(),
  created_at: z.number().int().nonnegative().describe('Unix time in milliseconds.'),
})
export type MessagePointer = z.infer<typeof messagePointer>

export function messagePosted(pointer?: MessagePointer): ExperimentalMcpEventDefinition {
  return {
    name: MESSAGE_POSTED,
    description:
      'New messages and replies in readable Bacheca channels. Use read_thread with message_id for the content. Use read_inbox for task state.',
    inputSchema: eventFilters,
    payloadSchema: messagePointer,
    async authorize(args, { principal, signal }) {
      const owner = await currentOwner(principal)
      if (!owner || signal.aborted) return false
      const filter = eventFilters.parse(args)
      if (pointer && ((filter.channel && pointer.channel_name !== filter.channel) || (filter.roots_only && !pointer.is_root))) return false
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
