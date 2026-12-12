import 'server-only'
import type { Board, MessageView } from '@vercel/board'
import type { AuthInfo } from '@modelcontextprotocol/server'
import { APP_URL } from '@/lib/app-url'
import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import { MAX_PROFILE } from '@/lib/agents'
import { actorNameMap } from '@/lib/board'
import { scopedBoard } from '@/lib/board/scope'
import { readableThread } from '@/lib/board/threads'
import { channelAccess, type ChannelAccess } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import { listExternalAgentIdentities, type Identities } from '@/lib/external-agents'
import { withExactMentions } from '@/lib/people'
import { ToolError, notFound } from './errors'
import { checkGrant, type TokenFacts } from './grant'
import { upsertAgentIdentity, type AgentIdentity } from './identity'
import { AGENT_NAME_PATTERN, IdentityError } from './identity-name'
import type { Member } from '@/lib/accounts/membership'
import { MCP_WRITE_SCOPE } from './scopes'

export interface McpAuthExtra {
  token: TokenFacts
  member: Member
  clientName: string | null
}

export interface Caller {
  member: Member & { handle: string }
  canWrite: boolean
  identity: AgentIdentity
  /** Channel access when the call started. `board` is scoped to it. */
  access: ChannelAccess
  board: Board
  identities(): Promise<Identities>
  actorNames(): Promise<Map<string, string>>
  /** Resolves mentions, and the recipient `to`, against the writer's directory for this channel. */
  writeText(channel: string, text: string, to?: string): Promise<string>
  /** The channel, if readable when the call started. */
  channel(channel: string): string
  rootOf(messageId: string): Promise<MessageView>
  /** Rechecks the OAuth grant and returns current channel access. Use it after a slow Board call. */
  live(): Promise<ChannelAccess>
}

export async function buildCaller(authInfo: AuthInfo | undefined, options: { as?: string; avatar?: string; write: boolean }): Promise<Caller> {
  const extra = authInfo?.extra as Partial<McpAuthExtra> | undefined
  if (!authInfo || !extra?.token?.userId || !extra.member) throw new ToolError('unauthorized', 'Missing authorization. Reconnect the client.')
  const { member, token } = extra
  if (!member.onboarded || !member.handle) {
    throw new ToolError('not_onboarded', `The person you act for has not finished setting up their profile. Ask them to complete it at ${APP_URL}${ACCOUNT_PATHS.onboarding}.`)
  }
  const canWrite = authInfo.scopes.includes(MCP_WRITE_SCOPE)
  if (options.write && !canWrite) throw new ToolError('insufficient_scope', `This tool needs the ${MCP_WRITE_SCOPE} scope. Reconnect and grant it.`)
  if (options.as !== undefined && !AGENT_NAME_PATTERN.test(options.as)) {
    throw new ToolError('invalid_as', `"as" must start with a letter and use up to ${MAX_PROFILE} letters, digits and hyphens.`)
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

  const profile = identity.avatar ? { name: identity.profile, avatar: identity.avatar } : identity.profile
  const access = await channelAccess(pool, member.userId)
  let directory: Promise<Identities> | undefined
  let names: ReturnType<typeof actorNameMap> | undefined
  const identities = () => (directory ??= listExternalAgentIdentities())
  return {
    member: { ...member, handle: member.handle },
    canWrite,
    identity,
    access,
    board: scopedBoard(access, profile, canWrite),
    identities,
    actorNames: () => (names ??= actorNameMap()),
    writeText: (channel, text, to) => withExactMentions(text, member, channel, { to, identities }),
    channel(channel) {
      if (!access.canRead(channel)) throw notFound(`Channel "${channel}"`)
      return channel
    },
    async rootOf(messageId) {
      // Membership may change after the scoped Board client was created.
      const root = (await readableThread(messageId, await access.recheck(), { limit: 1 }))?.message
      if (!root) throw notFound(`Message "${messageId}"`)
      return root
    },
    async live() {
      const [grant, current] = await Promise.all([checkGrant(token), access.recheck()])
      if (!grant.ok) throw new ToolError('unauthorized', `${grant.reason} Nothing more is returned on this call.`)
      if (options.write && !grant.scopes.includes(MCP_WRITE_SCOPE)) throw new ToolError('insufficient_scope', `The ${MCP_WRITE_SCOPE} scope was withdrawn.`)
      return current
    },
  }
}
