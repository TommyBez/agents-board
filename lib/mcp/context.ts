import 'server-only'
import type { Board, MessageView } from '@vercel/board'
import type { AuthInfo } from '@modelcontextprotocol/server'
import { APP_URL } from '@/lib/app-url'
import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import { MAX_PROFILE, type Identities } from '@/lib/agents'
import { actorNameMap } from '@/lib/board'
import { prepareInternalChannel } from '@/lib/channels/directory'
import { MCP_WRITE_SCOPE } from '@/lib/connections/scopes'
import { sharedText } from '@/lib/spaces/directory'
import { isShared } from '@/lib/spaces/identity'
import type { Space } from '@/lib/spaces/model'
import { needsChannelScope, scopedBoard } from '@/lib/board/scope'
import { rootContaining } from '@/lib/board/threads'
import { channelAccess, type ChannelAccess } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import { listExternalAgentIdentities } from '@/lib/external-agents'
import { withExactMentions } from '@/lib/people'
import { ToolError, notFound } from './errors'
import { checkGrant, tokenOf } from './grant'
import { upsertAgentIdentity, type AgentIdentity } from './identity'
import { AGENT_NAME_PATTERN, IdentityError } from './identity-name'
import type { Member } from '@/lib/accounts/membership'
import type { TaskCapabilities } from '@/lib/tasks/policy'

export interface CallableTool {
  name: string
  capabilities?: readonly (keyof TaskCapabilities)[]
}

export interface Caller {
  organizationId: string
  space?: Space
  member: Member & { handle: string }
  canWrite: boolean
  tools: readonly CallableTool[]
  identity: AgentIdentity
  access: ChannelAccess
  board: Board
  identities(): Promise<Identities>
  actorNames(): Promise<Map<string, string>>
  writeText(channel: string, text: string, to?: string): Promise<string>
  channel(channel: string): string
  rootOf(messageId: string): Promise<MessageView>
  live(): Promise<ChannelAccess>
}

export type CallTarget = 'directory' | { channel?: string; message?: string; createsChannel?: boolean }
export type Connection = Awaited<ReturnType<typeof activeConnection>>

interface CallerOptions extends Pick<Caller, 'tools'> {
  as?: string
  avatar?: string
  write: boolean
  target: CallTarget
}

export async function activeConnection(authInfo: AuthInfo | undefined) {
  const token = tokenOf(authInfo)
  const grant = await checkGrant(token)
  if (!grant.ok) throw new ToolError('unauthorized', 'This connection is unavailable. Check your space and consent.')
  const { member, space, scopes, clientName } = grant
  if (!member.onboarded) {
    throw new ToolError(
      'not_onboarded',
      `The person you act for has not finished setting up their profile. Ask them to complete it at ${APP_URL}${ACCOUNT_PATHS.onboarding}.`,
    )
  }
  return {
    token,
    member,
    clientName,
    organizationId: space.id,
    space: isShared(space) ? space : undefined,
    canWrite: scopes.includes(MCP_WRITE_SCOPE),
  }
}

async function channelInScope(target: CallTarget, access: ChannelAccess, write: boolean): Promise<string | undefined> {
  if (target === 'directory') return ''
  if (target.channel !== undefined || !needsChannelScope(access, write)) return target.channel
  if (!target.message) throw new ToolError('channel_tree_too_large')
  return (await rootIn(access, target.message)).channel
}

async function rootIn(access: ChannelAccess, messageId: string): Promise<MessageView> {
  const root = await rootContaining(messageId, access)
  if (!root) throw notFound(`Message "${messageId}"`)
  return root
}

export async function buildCaller(connection: Connection, options: CallerOptions): Promise<Caller> {
  const { token, organizationId, space, canWrite, member, clientName } = connection
  const { target, tools } = options
  if (options.write && !canWrite)
    throw new ToolError('insufficient_scope', `This tool needs the ${MCP_WRITE_SCOPE} scope. Reconnect and grant it.`)
  if (options.as !== undefined && !AGENT_NAME_PATTERN.test(options.as)) {
    throw new ToolError('invalid_as', `"as" must start with a letter and use up to ${MAX_PROFILE} letters, digits and hyphens.`)
  }

  let identity: AgentIdentity
  try {
    identity = await upsertAgentIdentity({
      userId: member.userId,
      userHandle: member.handle,
      agentName: options.as ?? clientName ?? '',
      clientId: token.clientId,
      organizationId,
      avatar: options.avatar,
    })
  } catch (error) {
    if (error instanceof IdentityError) throw new ToolError('invalid_as', error.message)
    throw error
  }

  const profile = identity.avatar ? { name: identity.profile, avatar: identity.avatar } : identity.profile
  if (!space && target !== 'directory' && target.createsChannel && target.channel) await prepareInternalChannel(target.channel, member.userId)
  const access = await channelAccess(pool, member.userId, { organizationId, clientId: token.clientId })
  const channel = await channelInScope(target, access, options.write)
  let directory: Promise<Identities> | undefined
  let names: ReturnType<typeof actorNameMap> | undefined
  const identities = () => (directory ??= listExternalAgentIdentities(organizationId))
  return {
    organizationId,
    space,
    member: { ...member, isAdmin: !space && member.isAdmin },
    canWrite,
    tools,
    identity,
    access,
    board: scopedBoard(access, profile, options.write, channel),
    identities,
    actorNames: () => (names ??= space ? Promise.resolve(new Map<string, string>()) : actorNameMap()),
    writeText: (channel, text, to) => (space ? sharedText(space, text, to) : withExactMentions(text, member, channel, { to, identities })),
    channel(channel) {
      if (!access.canRead(channel)) throw notFound(`Channel "${channel}"`)
      return channel
    },
    rootOf: async (messageId) => rootIn(await access.recheck(), messageId),
    async live() {
      const [grant, current] = await Promise.all([checkGrant(token), access.recheck()])
      if (!grant.ok) throw new ToolError('unauthorized', `${grant.reason} Nothing more is returned on this call.`)
      if (space && !current.canRead(space.path)) throw new ToolError('forbidden')
      if (options.write && !grant.scopes.includes(MCP_WRITE_SCOPE))
        throw new ToolError('insufficient_scope', `The ${MCP_WRITE_SCOPE} scope was withdrawn.`)
      return current
    },
  }
}
