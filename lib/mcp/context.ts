import 'server-only'
import type { AuthInfo } from '@modelcontextprotocol/server'
import type { Board, MessageView } from '@vercel/board'

import type { Member } from '@/lib/accounts/membership'
import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import { MAX_PROFILE } from '@/lib/agents'
import type { Identities } from '@/lib/agents'
import { APP_URL } from '@/lib/app-url'
import { actorNameMap } from '@/lib/board'
import { needsChannelScope, scopedBoard } from '@/lib/board/scope'
import { rootContaining } from '@/lib/board/threads'
import { prepareInternalChannel } from '@/lib/channels/directory'
import { channelAccess } from '@/lib/channels/visibility'
import type { ChannelAccess } from '@/lib/channels/visibility'
import { MCP_WRITE_SCOPE } from '@/lib/connections/scopes'
import { pool } from '@/lib/db'
import { listExternalAgentIdentities } from '@/lib/external-agents'
import { withExactMentions } from '@/lib/people'
import { sharedText } from '@/lib/spaces/directory'
import { isShared } from '@/lib/spaces/identity'
import type { Space } from '@/lib/spaces/model'
import type { TaskCapabilities } from '@/lib/tasks/policy'

import { ToolError, notFound } from './errors'
import { checkGrant, tokenOf } from './grant'
import { upsertAgentIdentity } from './identity'
import type { AgentIdentity } from './identity'
import { AGENT_NAME_PATTERN, IdentityError } from './identity-name'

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
  identities: () => Promise<Identities>
  actorNames: () => Promise<Map<string, string>>
  writeText: (channel: string, text: string, to?: string) => Promise<string>
  channel: (channel: string) => string
  rootOf: (messageId: string) => Promise<MessageView>
  live: () => Promise<ChannelAccess>
}

export type CallTarget = 'directory' | { channel?: string; message?: string; createsChannel?: boolean }
export type Connection = Awaited<ReturnType<typeof activeConnection>>

interface CallerOptions extends Pick<Caller, 'tools'> {
  as?: string
  avatar?: string
  write: boolean
  target: CallTarget
}

export const activeConnection = async (authInfo: AuthInfo | undefined) => {
  const token = tokenOf(authInfo)
  const grant = await checkGrant(token)
  if (!grant.ok) {
    throw new ToolError('unauthorized', 'This connection is unavailable. Check your space and consent.')
  }
  const { member, space, scopes, clientName } = grant
  if (!member.onboarded) {
    throw new ToolError(
      'not_onboarded',
      `The person you act for has not finished setting up their profile. Ask them to complete it at ${APP_URL}${ACCOUNT_PATHS.onboarding}.`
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

const channelInScope = async (target: CallTarget, access: ChannelAccess, write: boolean): Promise<string | undefined> => {
  if (target === 'directory') {
    return ''
  }
  if (target.channel !== undefined || !needsChannelScope(access, write)) {
    return target.channel
  }
  if (target.message === undefined) {
    throw new ToolError('channel_tree_too_large')
  }
  const root = await rootIn(access, target.message)
  return root.channel
}

const rootIn = async (access: ChannelAccess, messageId: string): Promise<MessageView> => {
  const root = await rootContaining(messageId, access)
  if (!root) {
    throw notFound(`Message "${messageId}"`)
  }
  return root
}

export const buildCaller = async (connection: Connection, options: CallerOptions): Promise<Caller> => {
  const { token, organizationId, space, canWrite, member, clientName } = connection
  const { target, tools } = options
  if (options.write && !canWrite) {
    throw new ToolError('insufficient_scope', `This tool needs the ${MCP_WRITE_SCOPE} scope. Reconnect and grant it.`)
  }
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
    if (error instanceof IdentityError) {
      throw new ToolError('invalid_as', error.message)
    }
    throw error
  }

  const profile = identity.avatar === null ? identity.profile : { name: identity.profile, avatar: identity.avatar }
  if (!space && target !== 'directory' && target.createsChannel === true && target.channel !== undefined) {
    await prepareInternalChannel(target.channel, member.userId)
  }
  const access = await channelAccess(pool, member.userId, { organizationId, clientId: token.clientId })
  const channel = await channelInScope(target, access, options.write)
  let directory: Promise<Identities> | undefined
  let names: ReturnType<typeof actorNameMap> | undefined
  const identities = async () => await (directory ??= listExternalAgentIdentities(organizationId))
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
    actorNames: async () => await (names ??= space ? Promise.resolve(new Map<string, string>()) : actorNameMap()),
    writeText: async (path, text, to) =>
      space ? await sharedText(space, text, to) : await withExactMentions(text, member, path, { to, identities }),
    channel(path) {
      if (!access.canRead(path)) {
        throw notFound(`Channel "${path}"`)
      }
      return path
    },
    rootOf: async (messageId) => await rootIn(await access.recheck(), messageId),
    async live() {
      const [grant, current] = await Promise.all([checkGrant(token), access.recheck()])
      if (!grant.ok) {
        throw new ToolError('unauthorized', `${grant.reason} Nothing more is returned on this call.`)
      }
      if (space && !current.canRead(space.path)) {
        throw new ToolError('forbidden')
      }
      if (options.write && !grant.scopes.includes(MCP_WRITE_SCOPE)) {
        throw new ToolError('insufficient_scope', `The ${MCP_WRITE_SCOPE} scope was withdrawn.`)
      }
      return current
    },
  }
}
