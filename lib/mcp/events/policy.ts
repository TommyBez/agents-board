import 'server-only'
import type { AuthInfo } from '@modelcontextprotocol/server'
import type { ExperimentalMcpEventDefinition } from 'mcp-handler'
import { z } from 'zod'
import { readableThread } from '@/lib/board/threads'
import { channelAccess } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import { boardGrant } from '../clients'
import type { McpAuthExtra } from '../context'
import { checkGrant } from '../grant'
import { loadMember } from '../member'
import { MCP_RESOURCE_URL } from '../resource'
import { MCP_READ_SCOPE } from '../scopes'
import { eventSchemas, isEventName, matches, MESSAGE_POSTED, parseFilters, type PointerNotice } from './contract'
import { eventsEnabled, workspaceId } from './source'

const principalSchema = z.strictObject({
  workspace: z.string(),
  organizationId: z.string().default('interno'),
  resource: z.string(),
  userId: z.string(),
  clientId: z.string(),
  consentId: z.string(),
  authorizedAt: z.number().int(),
})
type EventOwner = z.infer<typeof principalSchema>

export function eventOwner(principal: string): EventOwner {
  const owner = principalSchema.parse(JSON.parse(principal))
  if (owner.resource !== MCP_RESOURCE_URL || owner.workspace !== workspaceId()) throw new Error('Invalid event workspace')
  return owner
}

export function isCurrentConsent(owner: EventOwner, consent: { id: string; updatedAt: Date } | null | undefined): boolean {
  return Boolean(consent && consent.id === owner.consentId && consent.updatedAt.getTime() === owner.authorizedAt)
}

export async function getPrincipal(auth: AuthInfo) {
  const { token } = auth.extra as Partial<McpAuthExtra>
  if (!eventsEnabled() || !token || !auth.scopes.includes(MCP_READ_SCOPE) || token.clientId !== auth.clientId)
    throw new Error('Missing event authorization')
  const grant = await checkGrant(token)
  if (!grant.ok || !grant.member.onboarded) throw new Error('Missing event authorization')
  return JSON.stringify({
    workspace: workspaceId(),
    ...(grant.organizationId === 'interno' ? {} : { organizationId: grant.organizationId }),
    resource: MCP_RESOURCE_URL,
    userId: token.userId,
    clientId: token.clientId,
    consentId: grant.consentId,
    authorizedAt: grant.authorizedAt.getTime(),
  })
}

async function currentOwner(principal: string) {
  const owner = eventOwner(principal)
  const [member, grant] = await Promise.all([loadMember(owner.userId), boardGrant(owner.userId, owner.clientId)])
  const consent = grant && { id: grant.consentId, updatedAt: grant.updatedAt }
  return member.ok && member.member.onboarded && owner.organizationId === grant?.organizationId && isCurrentConsent(owner, consent) ? owner : null
}

export function eventDefinition(name: string, notice?: PointerNotice): ExperimentalMcpEventDefinition {
  if (!isEventName(name)) throw new Error('Unsupported event')
  const { input, payload } = eventSchemas(name)
  return {
    name,
    description:
      name === MESSAGE_POSTED
        ? 'New messages and replies. Use read_thread with message_id for the content.'
        : 'Task changes, including assignment and dependency readiness. Read the current task before acting.',
    inputSchema: input,
    payloadSchema: payload,
    async authorize(args, { principal, signal }) {
      const owner = await currentOwner(principal)
      if (!owner || signal.aborted) return false
      const filter = parseFilters(name, args)
      if (notice && !matches(filter, notice)) return false
      const path = notice?.data.channel_name ?? filter.channel
      const access = await channelAccess(pool, owner.userId, owner)
      if (path && !access.canRead(path)) return false
      if (filter.thread_id) {
        const root = (await readableThread(filter.thread_id, access, { limit: 1 }))?.message
        if (!root || (path && root.channel !== path) || (notice && root.id !== notice.data.thread_id)) return false
      }
      return true
    },
  }
}
