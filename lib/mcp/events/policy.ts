import 'server-only'
import type { AuthInfo } from '@modelcontextprotocol/server'
import type { ExperimentalMcpEventDefinition } from 'mcp-handler'
import { z } from 'zod'

import { rootContaining } from '@/lib/board/threads'
import { channelAccess } from '@/lib/channels/visibility'
import { MCP_RESOURCE_URL } from '@/lib/connections/resource'
import { db } from '@/lib/db'
import { workspaceId } from '@/lib/queue'

import { checkGrant, currentGrant, tokenOf } from '../grant'
import { EVENTS, parseFilters } from './contract'
import type { Filters, Notice } from './contract'
import { eventsEnabled } from './source'

const principalSchema = z.strictObject({
  workspace: z.string(),
  organizationId: z.string(),
  resource: z.string(),
  userId: z.string(),
  clientId: z.string(),
  consentId: z.string(),
  authorizedAt: z.number().int(),
})
type EventOwner = z.infer<typeof principalSchema>

export const eventOwner = (principal: string): EventOwner => {
  const owner = principalSchema.parse(JSON.parse(principal))
  if (owner.resource !== MCP_RESOURCE_URL || owner.workspace !== workspaceId()) {
    throw new Error('Invalid event workspace')
  }
  return owner
}

export const isCurrentConsent = (owner: EventOwner, consent: { id: string; updatedAt: Date } | null | undefined): boolean =>
  Boolean(consent && consent.id === owner.consentId && consent.updatedAt.getTime() === owner.authorizedAt)

export const getPrincipal = async (auth: AuthInfo) => {
  const token = tokenOf(auth)
  const grant = await checkGrant(token)
  if (!eventsEnabled() || !grant.ok || !grant.member.onboarded) {
    throw new Error('Missing event authorization')
  }
  return JSON.stringify({
    workspace: workspaceId(),
    organizationId: grant.space.id,
    resource: MCP_RESOURCE_URL,
    userId: token.userId,
    clientId: token.clientId,
    consentId: grant.consentId,
    authorizedAt: grant.authorizedAt.getTime(),
  })
}

const ownerAccess = async (principal: string) => {
  const owner = eventOwner(principal)
  const grant = await currentGrant(owner.userId, owner.clientId)
  if (!grant.ok || !grant.member.onboarded || grant.space.id !== owner.organizationId) {
    return null
  }
  const current = isCurrentConsent(owner, { id: grant.consentId, updatedAt: grant.authorizedAt })
  return current ? await channelAccess(db, owner.userId, owner) : null
}

export const resolveFilters = async (principal: string, name: string, args: unknown): Promise<Filters | null> => {
  const filters = parseFilters(name, args)
  const access = await ownerAccess(principal)
  if (!access || (filters.channel !== undefined && !access.canRead(filters.channel))) {
    return null
  }
  if (filters.thread_id === undefined) {
    return filters
  }
  const root = await rootContaining(filters.thread_id, access)
  if (!root || (filters.channel !== undefined && filters.channel !== root.channel)) {
    return null
  }
  return { ...filters, thread_id: root.id, channel: root.channel }
}

export const mayDeliver = async (principal: string, args: unknown, notice: Notice): Promise<boolean> => {
  const filters = parseFilters(notice.name, args)
  const access = await ownerAccess(principal)
  const { channel_name, thread_id } = notice.data
  if (access?.canRead(channel_name) !== true) {
    return false
  }
  if (filters.thread_id === undefined) {
    return true
  }
  const root = await rootContaining(thread_id, access)
  return root?.id === thread_id && root.channel === channel_name
}

export const eventDefinitions: ExperimentalMcpEventDefinition[] = Object.entries(EVENTS).map(([name, event]) => ({
  name,
  ...event,
  authorize: async (args, { principal }) => (await resolveFilters(principal, name, args)) !== null,
}))
