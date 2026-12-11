import 'server-only'
import type { AsOptions, Board, MessageView } from '@vercel/board'
import type { AuthInfo } from '@modelcontextprotocol/server'
import { APP_URL } from '@/lib/app-url'
import { actorNameMap, team } from '@/lib/board'
import type { Identities } from '@/lib/board/actors'
import { readableRoot } from '@/lib/board/threads'
import { CHANNEL_PATTERN } from '@/lib/channels/policy'
import { channelAccess, channelVisibility, isReadable } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import { withExactMentions } from '@/lib/people'
import { MCP_WRITE_SCOPE } from './config'
import { listExternalAgentIdentities } from './directory'
import { ToolError, notFound } from './errors'
import { checkGrant, type TokenFacts } from './grant'
import { upsertAgentIdentity, type AgentIdentity } from './identity'
import { AGENT_NAME_PATTERN, IdentityError } from './identity-name'
import type { McpMember } from './member'

export interface McpAuthExtra {
  token: TokenFacts
  member: McpMember
  clientName: string | null
}

export interface Caller {
  member: McpMember & { handle: string }
  canWrite: boolean
  identity: AgentIdentity
  board: Board
  identities(): Promise<Identities>
  actorNames(): Promise<Map<string, string>>
  writeText(channel: string, text: string): Promise<string>
  canRead(channel: string): boolean
  channel(channel: string): string
  rootOf(messageId: string): Promise<MessageView>
  revalidate(): Promise<void>
  canReadNow(channel: string): Promise<boolean>
}

function permissions(denied: Set<string>, canWrite: boolean): NonNullable<AsOptions['can']> {
  const can: Record<string, readonly ('read' | 'post' | 'react' | 'label')[]> = {
    '*': canWrite ? ['read', 'post', 'react', 'label'] : ['read'],
  }
  for (const path of denied) can[path] = []
  return can
}

export async function buildCaller(authInfo: AuthInfo | undefined, options: { as?: string; avatar?: string; write: boolean }): Promise<Caller> {
  const extra = authInfo?.extra as Partial<McpAuthExtra> | undefined
  if (!authInfo || !extra?.token?.userId || !extra.member) throw new ToolError('unauthorized', 'Missing authorization. Reconnect the client.')
  const { member, token } = extra
  if (!member.onboarded || !member.handle) {
    throw new ToolError('not_onboarded', `The person you act for has not finished setting up their profile. Ask them to complete it at ${APP_URL}/onboarding.`)
  }
  const canWrite = authInfo.scopes.includes(MCP_WRITE_SCOPE)
  if (options.write && !canWrite) throw new ToolError('insufficient_scope', `This tool needs the ${MCP_WRITE_SCOPE} scope. Reconnect and grant it.`)
  if (options.as !== undefined && !AGENT_NAME_PATTERN.test(options.as)) {
    throw new ToolError('invalid_as', '"as" must start with a letter and use up to 32 letters, digits and hyphens.')
  }

  let identity: AgentIdentity
  try {
    identity = await upsertAgentIdentity({
      userId: member.userId,
      userHandle: member.handle,
      agentName: options.as ?? extra.clientName ?? '',
      clientId: authInfo.clientId,
      avatar: options.avatar,
    })
  } catch (error) {
    if (error instanceof IdentityError) throw new ToolError('invalid_as', error.message)
    throw error
  }

  const access = await channelAccess(pool, member.userId)
  const profile = identity.avatar ? { name: identity.profile, avatar: identity.avatar } : identity.profile
  let directory: Promise<Identities> | undefined
  let names: ReturnType<typeof actorNameMap> | undefined
  const identities = () => (directory ??= listExternalAgentIdentities())
  return {
    member: { ...member, handle: member.handle },
    canWrite,
    identity,
    board: team.as(profile, { can: permissions(access.denied, canWrite) }),
    identities,
    actorNames: () => (names ??= actorNameMap()),
    writeText: (channel, text) => withExactMentions(text, member, channel, identities),
    canRead: access.canRead,
    channel(channel) {
      if (!CHANNEL_PATTERN.test(channel) || !access.canRead(channel)) throw notFound(`Channel "${channel}"`)
      return channel
    },
    async rootOf(messageId) {
      // Membership may change after the scoped Board client was created.
      const root = await readableRoot(messageId, member.userId)
      if (!root || !access.canRead(root.channel)) throw notFound(`Message "${messageId}"`)
      return root
    },
    async revalidate() {
      const grant = await checkGrant(token)
      if (!grant.ok) throw new ToolError('unauthorized', `${grant.reason} Nothing more is returned on this call.`)
      if (options.write && !grant.scopes.includes(MCP_WRITE_SCOPE)) throw new ToolError('insufficient_scope', `The ${MCP_WRITE_SCOPE} scope was withdrawn.`)
    },
    async canReadNow(channel) {
      return isReadable(await channelVisibility(pool, channel, member.userId))
    },
  }
}
