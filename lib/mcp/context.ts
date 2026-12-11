import 'server-only'
import type { AsOptions, Board } from '@vercel/board'
import type { AuthInfo } from '@modelcontextprotocol/server'
import { team } from '@/lib/board'
import { canAccessChannel, channelOfMessage, getPrivateChannelAccess, type PrivateChannelAccess } from '@/lib/channel-access'
import { listExternalAgentIdentities, type ExternalAgentIdentity } from '@/lib/chat'
import { APP_URL } from '@/lib/app-url'
import { MCP_WRITE_SCOPE } from './config'
import { ToolError, notFound } from './errors'
import { checkGrant, type TokenFacts } from './grant'
import { AGENT_NAME_PATTERN, IdentityError, normalizeAgentName, upsertAgentIdentity, type AgentIdentity } from './identity'
import type { McpMember } from './member'

/** What the route verified, handed to every tool through `authInfo.extra`. */
export interface McpAuthExtra {
  /** The token's claims, to check it against the live grant again during a long call. */
  token: TokenFacts
  member: McpMember
  /** The name the OAuth client registered with: a claim of its own, used only for the default identity. */
  clientName: string | null
}

const CHANNEL_PATTERN = /^[a-z0-9][a-z0-9-]{0,31}$/
const MESSAGE_ID_PATTERN = /^[\w-]{1,128}$/

export function isChannelName(channel: string): boolean {
  return CHANNEL_PATTERN.test(channel)
}

/** Everything a tool call acts with: re-derived on every call, since the server is stateless. */
export interface Caller {
  member: McpMember & { handle: string }
  clientId: string
  canWrite: boolean
  identity: AgentIdentity
  /** The Board handle for this identity, narrowed to what the person may do. */
  board: Board
  access: PrivateChannelAccess
  identities: Map<string, ExternalAgentIdentity>
  canRead(channel: string): boolean
  /** The channel, if the person can read it; a ToolError otherwise. */
  channel(channel: string): string
  /** The channel of a message (root or reply), if the person can read it; a ToolError otherwise. */
  channelOf(messageId: string): Promise<string>
  /**
   * Checks again, against the database as it is now, that the person may still act, the client is
   * still authorized and still has the scopes this call needs. For calls that outlive the request
   * check (wait_for_activity): a ToolError when access ended.
   */
  revalidate(): Promise<void>
  /** Whether the person can read the channel now: the database, not the snapshot taken at the call's start. */
  canReadNow(channel: string): Promise<boolean>
}

function extraOf(authInfo: AuthInfo | undefined): McpAuthExtra | null {
  const extra = authInfo?.extra as Partial<McpAuthExtra> | undefined
  return extra?.token?.userId && extra.member ? (extra as McpAuthExtra) : null
}

const READ_PERMISSIONS = ['read'] as const
const WRITE_PERMISSIONS = ['read', 'post', 'react', 'label'] as const

/**
 * Second line of defence after the app's own checks: the Board handle can do no more than the
 * token's scopes allow, and nothing at all in private channels the person isn't a member of or in archived ones.
 */
export function canFor(access: PrivateChannelAccess, canWrite: boolean): NonNullable<AsOptions['can']> {
  const can: Record<string, readonly ('read' | 'post' | 'react' | 'label')[]> = { '*': canWrite ? WRITE_PERMISSIONS : READ_PERMISSIONS }
  for (const path of access.privatePaths) if (!access.memberOf.has(path)) can[path] = []
  for (const path of access.archived) can[path] = []
  return can
}

export function validAgentName(name: string | undefined): string | undefined {
  if (name === undefined) return undefined
  if (!AGENT_NAME_PATTERN.test(name)) throw new ToolError('invalid_as', '"as" must start with a letter and use up to 32 letters, digits and hyphens.')
  return name
}

export async function buildCaller(authInfo: AuthInfo | undefined, options: { as?: string; avatar?: string; write: boolean }): Promise<Caller> {
  const extra = extraOf(authInfo)
  if (!authInfo || !extra) throw new ToolError('unauthorized', 'Missing authorization. Reconnect the client.')
  const { member } = extra
  if (!member.onboarded || !member.handle) {
    throw new ToolError('not_onboarded', `The person you act for has not finished setting up their profile. Ask them to complete it at ${APP_URL}/onboarding.`)
  }
  const canWrite = authInfo.scopes.includes(MCP_WRITE_SCOPE)
  if (options.write && !canWrite) throw new ToolError('insufficient_scope', `This tool needs the ${MCP_WRITE_SCOPE} scope. Reconnect and grant it.`)

  const agentName = validAgentName(options.as) ?? normalizeAgentName(extra.clientName ?? '')
  let identity: AgentIdentity
  try {
    identity = await upsertAgentIdentity({ userId: member.userId, userHandle: member.handle, agentName, clientId: authInfo.clientId, avatar: options.avatar })
  } catch (error) {
    if (error instanceof IdentityError) throw new ToolError('invalid_as', error.message)
    throw error
  }

  const [access, identities] = await Promise.all([getPrivateChannelAccess(member.userId), listExternalAgentIdentities()])
  const canRead = (channel: string) => !access.archived.has(channel) && (!access.privatePaths.has(channel) || access.memberOf.has(channel))
  const board = team.as(identity.avatar ? { name: identity.profile, avatar: identity.avatar } : identity.profile, { can: canFor(access, canWrite) })

  return {
    member: { ...member, handle: member.handle },
    clientId: authInfo.clientId,
    canWrite,
    identity,
    board,
    access,
    identities,
    canRead,
    channel(channel) {
      if (!isChannelName(channel) || !canRead(channel)) throw notFound(`Channel "${channel}"`)
      return channel
    },
    async channelOf(messageId) {
      if (!MESSAGE_ID_PATTERN.test(messageId)) throw notFound(`Message "${messageId}"`)
      const channel = await channelOfMessage(messageId)
      // Checked against the database again, not only the snapshot: membership can change mid-call.
      if (!channel || !(await canAccessChannel(channel, member.userId))) throw notFound(`Message "${messageId}"`)
      return channel
    },
    async revalidate() {
      const grant = await checkGrant(extra.token)
      if (!grant.ok) throw new ToolError('unauthorized', `${grant.reason} Nothing more is returned on this call.`)
      if (options.write && !grant.scopes.includes(MCP_WRITE_SCOPE)) throw new ToolError('insufficient_scope', `The ${MCP_WRITE_SCOPE} scope was withdrawn.`)
    },
    canReadNow(channel) {
      return canAccessChannel(channel, member.userId)
    },
  }
}
