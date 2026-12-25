import 'server-only'
import type { AuthInfo } from '@modelcontextprotocol/server'
import type { Board } from '@vercel/board'
import type { ExperimentalMcpEventDefinition } from 'mcp-handler'
import { z } from 'zod'

import { SYSTEM_HANDLE } from '@/lib/agents'
import { team } from '@/lib/board'
import { boardDeployment } from '@/lib/board/connection'
import { rootContaining } from '@/lib/board/threads'
import { BOARD_PATH } from '@/lib/board/watch'
import { channelAccess } from '@/lib/channels/visibility'
import { MCP_RESOURCE_URL } from '@/lib/connections/resource'
import { db } from '@/lib/db'
import { queuesAvailable, workspaceId } from '@/lib/queue'

import { checkGrant, currentGrant, tokenOf } from '../grant'
import { EVENTS, parseFilters } from './contract'
import type { Filters, Notice } from './contract'

const registrationSchema = z.object({
  path: z.literal(BOARD_PATH),
  watch: z.object({ [SYSTEM_HANDLE]: z.object({ tail: z.literal('') }) }),
})

export const eventsEnabled = () => queuesAvailable() && boardDeployment().watchers

export const eventsAvailable = async (board: Pick<Board, 'fetch' | 'me'> = team) => {
  if (!eventsEnabled()) {
    return false
  }
  try {
    if (!boardDeployment().hosted) {
      await board.me()
      return true
    }
    const response = await board.fetch(new Request(`https://board.invalid${BOARD_PATH}/watchers`, { method: 'POST' }))
    return response.ok && registrationSchema.safeParse(await response.json()).success
  } catch (error) {
    console.error('[t-board] board watcher not registered:', error)
    return false
  }
}

const principalSchema = z.strictObject({
  workspace: z.string(),
  organizationId: z.string(),
  resource: z.string(),
  userId: z.string(),
  clientId: z.string(),
  consentId: z.string(),
  authorizedAt: z.int(),
})
type EventOwner = z.infer<typeof principalSchema>

export const eventOwner = (principal: string): EventOwner => {
  const owner = principalSchema.parse(JSON.parse(principal))
  if (owner.resource !== MCP_RESOURCE_URL || owner.workspace !== workspaceId()) {
    throw new Error('Invalid event workspace')
  }
  return owner
}

export const isCurrentConsent = (owner: EventOwner, consent?: { consentId: string; authorizedAt: Date }): boolean =>
  consent?.consentId === owner.consentId && consent.authorizedAt.getTime() === owner.authorizedAt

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
  const current = grant.ok && grant.member.onboarded && grant.space.id === owner.organizationId && isCurrentConsent(owner, grant)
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

export const mayDeliver = async (principal: string, args: Record<string, unknown>, { channel_name, thread_id }: Notice['data']) => {
  const access = await ownerAccess(principal)
  if (access?.canRead(channel_name) !== true) {
    return false
  }
  if (args.thread_id === undefined) {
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
