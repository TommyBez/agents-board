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
import { openChannel } from '@/lib/channels/manage'
import { CHANNEL_PATTERN } from '@/lib/channels/policy'
import { channelAccess } from '@/lib/channels/visibility'
import type { ChannelAccess } from '@/lib/channels/visibility'
import type { LiveSpaceGrant } from '@/lib/connections/live'
import { MCP_WRITE_SCOPE } from '@/lib/connections/scopes'
import { db } from '@/lib/db'
import { listExternalAgentIdentities } from '@/lib/external-agents'
import { withExactMentions } from '@/lib/spaces/directory'
import { spaceTitle } from '@/lib/spaces/model'
import type { Space } from '@/lib/spaces/model'

import { ToolError, notFound } from './errors'
import { checkGrant, tokenOf } from './grant'
import { upsertAgentIdentity } from './identity'
import type { AgentIdentity } from './identity'
import { AGENT_NAME_PATTERN, IdentityError } from './identity-name'

export interface Caller {
  space: Space
  spaces: readonly LiveSpaceGrant[]
  member: Member & { handle: string }
  clientId: string
  canWrite: boolean
  identity: AgentIdentity
  access: ChannelAccess
  board: Board
  identities: () => Promise<Identities>
  actorNames: () => Promise<Map<string, string>>
  writeText: (channel: string, text: string, to?: string) => Promise<string>
  channel: (name: string) => string
  rootOf: (messageId: string) => Promise<MessageView>
  live: () => Promise<ChannelAccess>
}

export type CallTarget = 'directory' | { channel?: string; message?: string; createsChannel?: boolean }
export type Connection = Awaited<ReturnType<typeof activeConnection>>

interface CallerOptions {
  as?: string
  avatar?: string
  space?: string
  write: boolean
  target: CallTarget
}

export const activeConnection = async (authInfo: AuthInfo | undefined) => {
  const token = tokenOf(authInfo)
  const grant = await checkGrant(token)
  if (!grant.ok) {
    throw new ToolError('unauthorized', 'This connection is unavailable. Check your spaces and consent.')
  }
  const { member, spaces, scopes, clientName } = grant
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
    scopes,
    spaces,
    canWrite: spaces.some((entry) => entry.canWrite),
  }
}

const describeSpaces = (spaces: readonly LiveSpaceGrant[]) =>
  spaces.map(({ space, canWrite }) => `"${space.path}" (${spaceTitle(space)}, ${canWrite ? 'read/write' : 'read-only'})`).join(', ')

export const findSpaceGrant = (spaces: readonly LiveSpaceGrant[], requested: string): LiveSpaceGrant | undefined => {
  const trimmed = requested.trim()
  const byPath = spaces.find(({ space }) => space.path === trimmed)
  if (byPath) {
    return byPath
  }
  const lower = trimmed.toLowerCase()
  const byName = spaces.filter(({ space }) => spaceTitle(space).toLowerCase() === lower || space.name.toLowerCase() === lower)
  return byName.length === 1 ? byName[0] : undefined
}

const resolveSpaceForMessage = async (connection: Connection, messageId: string): Promise<LiveSpaceGrant | null> => {
  const checks = await Promise.all(
    connection.spaces.map(async (entry) => {
      const access = await channelAccess(db, connection.member.userId, {
        organizationId: entry.space.id,
        clientId: connection.token.clientId,
      })
      const root = await rootContaining(messageId, access).catch(() => null)
      return root ? entry : null
    })
  )
  return checks.find((entry) => entry !== null) ?? null
}

export const resolveSpaceGrant = async (
  connection: Connection,
  { space: requested, target }: Pick<CallerOptions, 'space' | 'target'>
): Promise<LiveSpaceGrant> => {
  if (requested !== undefined) {
    const matched = findSpaceGrant(connection.spaces, requested)
    if (!matched) {
      throw new ToolError(
        'invalid_space',
        `Space "${requested}" is not authorized for this connection. Authorized spaces: ${describeSpaces(connection.spaces)}.`
      )
    }
    return matched
  }
  if (connection.spaces.length === 1) {
    return connection.spaces[0]
  }
  if (target !== 'directory' && target.message !== undefined) {
    const inferred = await resolveSpaceForMessage(connection, target.message)
    if (inferred) {
      return inferred
    }
  }
  throw new ToolError(
    'space_required',
    `This connection has access to several spaces. Pass "space" with one of: ${describeSpaces(connection.spaces)}.`
  )
}

const channelInScope = async (target: CallTarget, access: ChannelAccess, write: boolean): Promise<string | undefined> => {
  if (target === 'directory') {
    return ''
  }
  if (target.channel !== undefined) {
    return access.named(target.channel)?.path ?? ''
  }
  if (!needsChannelScope(access, write)) {
    return undefined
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

const accessFor = async ({ token, member: { userId } }: Connection, space: Space, target: CallTarget): Promise<ChannelAccess> => {
  const scope = { organizationId: space.id, clientId: token.clientId }
  const access = await channelAccess(db, userId, scope)
  const name = target !== 'directory' && target.createsChannel === true ? target.channel : undefined
  if (name === undefined || access.named(name) || !CHANNEL_PATTERN.test(name)) {
    return access
  }
  const opening = await openChannel(space, name, { userId, isPrivate: false })
  if (!opening.ok) {
    throw new ToolError('channel_exists')
  }
  return await channelAccess(db, userId, scope)
}

export const buildCaller = async (connection: Connection, options: CallerOptions): Promise<Caller> => {
  const { token, member, clientName, spaces } = connection
  const { target } = options
  const { space, canWrite } = await resolveSpaceGrant(connection, options)
  if (options.write && !canWrite) {
    throw new ToolError(
      'insufficient_scope',
      `Write access is not enabled for space "${space.path}" (${spaceTitle(space)}). Enable write access in T-Board agent settings (scope ${MCP_WRITE_SCOPE}).`
    )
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
      organizationId: space.id,
      avatar: options.avatar,
    })
  } catch (error) {
    if (error instanceof IdentityError) {
      throw new ToolError('invalid_as', error.message)
    }
    throw error
  }

  const profile = identity.avatar === null ? identity.profile : { name: identity.profile, avatar: identity.avatar }
  const access = await accessFor(connection, space, target)
  const channel = await channelInScope(target, access, options.write)
  let directory: Promise<Identities> | undefined
  let names: ReturnType<typeof actorNameMap> | undefined
  const identities = async () => await (directory ??= listExternalAgentIdentities(space.id))
  return {
    space,
    spaces,
    member,
    clientId: token.clientId,
    canWrite,
    identity,
    access,
    board: scopedBoard(access, profile, options.write, channel),
    identities,
    actorNames: async () => await (names ??= actorNameMap()),
    writeText: async (path, text, to) => await withExactMentions(text, space, access.at(path), { to, identities }),
    channel(name) {
      const named = access.named(name)
      if (!named) {
        throw notFound(`Channel "${name}"`)
      }
      return named.path
    },
    rootOf: async (messageId) => await rootIn(await access.recheck(), messageId),
    async live() {
      const [grant, current] = await Promise.all([checkGrant(token), access.recheck()])
      if (!grant.ok) {
        throw new ToolError('unauthorized', `${grant.reason} Nothing more is returned on this call.`)
      }
      const spaceGrant = grant.spaces.find((entry) => entry.space.id === space.id)
      if (!spaceGrant) {
        throw new ToolError('unauthorized', `Access to space "${space.path}" was withdrawn. Nothing more is returned on this call.`)
      }
      if (options.write && !spaceGrant.canWrite) {
        throw new ToolError('insufficient_scope', `Write access to space "${space.path}" was withdrawn.`)
      }
      return current
    },
  }
}
