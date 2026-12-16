import 'server-only'
import type { Board, MessageView } from '@vercel/board'
import type { AuthInfo } from '@modelcontextprotocol/server'
import { APP_URL } from '@/lib/app-url'
import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import { MAX_PROFILE } from '@/lib/agents'
import { actorNameMap } from '@/lib/board'
import { prepareInternalChannel } from '@/lib/channels/directory'
import { connectionSpace } from '@/lib/spaces/access'
import { sharedText } from '@/lib/spaces/directory'
import { INTERNAL, type Space } from '@/lib/spaces/model'
import { needsChannelScope, scopedBoard } from '@/lib/board/scope'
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
  space?: Space
  member: Member & { handle: string }
  canWrite: boolean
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

interface CallerOptions {
  as?: string
  avatar?: string
  write: boolean
  createPath?: string
  channel?: string
  messageId?: string
  directoryOnly?: boolean
}

export async function activeConnection(authInfo: AuthInfo | undefined) {
  const extra = authInfo?.extra as Partial<McpAuthExtra> | undefined
  if (!authInfo || !extra?.token?.userId || !extra.member) throw new ToolError('unauthorized', 'Missing authorization. Reconnect the client.')
  const { member, token } = extra
  if (!member.onboarded || !member.handle) {
    throw new ToolError(
      'not_onboarded',
      `The person you act for has not finished setting up their profile. Ask them to complete it at ${APP_URL}${ACCOUNT_PATHS.onboarding}.`,
    )
  }
  const [grant, binding] = await Promise.all([checkGrant(token), connectionSpace(pool, member.userId, authInfo.clientId)])
  if (!binding || authInfo.clientId !== token.clientId || token.userId !== member.userId || !grant.ok || grant.organizationId !== binding.id) {
    throw new ToolError('unauthorized', 'This connection is unavailable. Check your space and consent.')
  }
  const space = binding.id !== INTERNAL ? binding : undefined
  const canWrite = authInfo.scopes.includes(MCP_WRITE_SCOPE) && grant.scopes.includes(MCP_WRITE_SCOPE)
  return { token, binding, space, canWrite, member: { ...member, handle: member.handle }, clientName: extra.clientName }
}

export async function buildCaller(authInfo: AuthInfo | undefined, options: CallerOptions): Promise<Caller> {
  const { token, binding, space, canWrite, member, clientName } = await activeConnection(authInfo)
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
      organizationId: binding.id,
      avatar: options.avatar,
    })
  } catch (error) {
    if (error instanceof IdentityError) throw new ToolError('invalid_as', error.message)
    throw error
  }

  const profile = identity.avatar ? { name: identity.profile, avatar: identity.avatar } : identity.profile
  if (!space && options.write && options.createPath) await prepareInternalChannel(options.createPath, member.userId)
  const access = await channelAccess(pool, member.userId, { organizationId: binding.id, clientId: token.clientId })
  if (space && !access.canRead(space.path)) throw new ToolError('forbidden')
  const writing = options.write && canWrite
  let channel = options.directoryOnly ? '' : options.channel
  if (channel === undefined && needsChannelScope(access, writing)) {
    if (!options.messageId) throw new ToolError('channel_tree_too_large')
    const root = (await readableThread(options.messageId, access, { limit: 1 }))?.message
    if (!root) throw notFound(`Message "${options.messageId}"`)
    channel = root.channel
  }
  let directory: Promise<Identities> | undefined
  let names: ReturnType<typeof actorNameMap> | undefined
  const identities = () => (directory ??= listExternalAgentIdentities(binding.id))
  return {
    space,
    member: { ...member, isAdmin: !space && member.isAdmin, handle: member.handle },
    canWrite,
    identity,
    access,
    board: scopedBoard(access, profile, writing, channel),
    identities,
    actorNames: () => (names ??= space ? Promise.resolve(new Map<string, string>()) : actorNameMap()),
    writeText: (channel, text, to) => (space ? sharedText(space, text, to) : withExactMentions(text, member, channel, { to, identities })),
    channel(channel) {
      if (!access.canRead(channel)) throw notFound(`Channel "${channel}"`)
      return channel
    },
    async rootOf(messageId) {
      const root = (await readableThread(messageId, await access.recheck(), { limit: 1 }))?.message
      if (!root) throw notFound(`Message "${messageId}"`)
      return root
    },
    async live() {
      const [grant, current] = await Promise.all([checkGrant(token), access.recheck()])
      if (!grant.ok) throw new ToolError('unauthorized', `${grant.reason} Nothing more is returned on this call.`)
      if (grant.organizationId !== binding.id || (space && !current.canRead(space.path))) throw new ToolError('forbidden')
      if (options.write && !grant.scopes.includes(MCP_WRITE_SCOPE))
        throw new ToolError('insufficient_scope', `The ${MCP_WRITE_SCOPE} scope was withdrawn.`)
      return current
    },
  }
}
