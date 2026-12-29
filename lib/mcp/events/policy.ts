import 'server-only'
import type { AuthInfo } from '@modelcontextprotocol/server'
import type { ExperimentalMcpEventDefinition } from 'mcp-handler'
import { z } from 'zod'

import { rootContaining } from '@/lib/board/threads'
import { channelAccess } from '@/lib/channels/visibility'
import { MCP_RESOURCE_URL } from '@/lib/connections/resource'
import { db } from '@/lib/db'
import { workspaceId } from '@/lib/queue'

import { findSpaceGrant } from '../context'
import { checkGrant, currentGrant, tokenOf } from '../grant'
import { eventSchemas, isEventName, matches, MESSAGE_POSTED, parseFilters } from './contract'
import type { Filters, PointerNotice } from './contract'
import { eventsEnabled } from './source'

const principalSchema = z.strictObject({
  workspace: z.string(),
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
    resource: MCP_RESOURCE_URL,
    userId: token.userId,
    clientId: token.clientId,
    consentId: grant.consentId,
    authorizedAt: grant.authorizedAt.getTime(),
  })
}

const currentOwnerGrant = async (principal: string) => {
  const owner = eventOwner(principal)
  const grant = await currentGrant(owner.userId, owner.clientId)
  if (!grant.ok || !grant.member.onboarded) {
    return null
  }
  if (!isCurrentConsent(owner, { id: grant.consentId, updatedAt: grant.authorizedAt })) {
    return null
  }
  return { owner, grant }
}

const accessIn = async (owner: EventOwner, organizationId: string) =>
  await channelAccess(db, owner.userId, { organizationId, clientId: owner.clientId })

const finalizeInSpace = async (owner: EventOwner, space: { id: string; path: string }, filters: Filters): Promise<Filters | null> => {
  const access = await accessIn(owner, space.id)
  if (filters.channel !== undefined && !access.named(filters.channel)) {
    return null
  }
  if (filters.thread_id === undefined) {
    return { ...filters, space: space.path }
  }
  const root = await rootContaining(filters.thread_id, access)
  if (!root) {
    return null
  }
  const { name: channel } = access.at(root.channel)
  return filters.channel === undefined || filters.channel === channel
    ? { ...filters, space: space.path, thread_id: root.id, channel }
    : null
}

export const resolveFilters = async (principal: string, name: string, args: unknown): Promise<Filters | null> => {
  const filters = parseFilters(name, args)
  const current = await currentOwnerGrant(principal)
  if (!current) {
    return null
  }
  const { owner, grant } = current
  if (filters.space !== undefined) {
    const matched = findSpaceGrant(grant.spaces, filters.space)
    return matched ? await finalizeInSpace(owner, matched.space, filters) : null
  }
  if (grant.spaces.length === 1) {
    const [only] = grant.spaces
    return await finalizeInSpace(owner, only.space, filters)
  }
  if (filters.thread_id === undefined) {
    return null
  }
  const threadId = filters.thread_id
  const candidates = await Promise.all(
    grant.spaces.map(async (entry) => {
      const access = await accessIn(owner, entry.space.id)
      const root = await rootContaining(threadId, access).catch(() => null)
      return root ? { space: entry.space, access, root } : null
    })
  )
  const found = candidates.find((item) => item !== null)
  if (!found) {
    return null
  }
  const { name: channel } = found.access.at(found.root.channel)
  return filters.channel === undefined || filters.channel === channel
    ? { ...filters, space: found.space.path, thread_id: found.root.id, channel }
    : null
}

export const mayDeliver = async (principal: string, args: unknown, notice: PointerNotice): Promise<boolean> => {
  const filters = parseFilters(notice.name, args)
  if (!matches(filters, notice)) {
    return false
  }
  const current = await currentOwnerGrant(principal)
  if (!current) {
    return false
  }
  const spaceGrant = current.grant.spaces.find(({ space }) => space.path === notice.data.space)
  if (!spaceGrant) {
    return false
  }
  const access = await accessIn(current.owner, spaceGrant.space.id)
  const { channel_name, thread_id } = notice.data
  const channel = access.named(channel_name)
  if (!channel) {
    return false
  }
  if (filters.thread_id === undefined) {
    return true
  }
  const root = await rootContaining(thread_id, access)
  return root?.id === thread_id && root.channel === channel.path
}

export const eventDefinition = (name: string): ExperimentalMcpEventDefinition => {
  if (!isEventName(name)) {
    throw new Error('Unsupported event')
  }
  const { input, payload } = eventSchemas(name)
  return {
    name,
    description:
      name === MESSAGE_POSTED
        ? 'New messages and replies. Use read_thread with message_id for the content.'
        : 'Task changes, including assignment and dependency readiness. Read the current task before acting.',
    inputSchema: input,
    payloadSchema: payload,
    authorize: async (args, { principal }) => (await resolveFilters(principal, name, args)) !== null,
  }
}
