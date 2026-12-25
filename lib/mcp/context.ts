import 'server-only'
import type { AuthInfo } from '@modelcontextprotocol/server'
import type { MessageView } from '@vercel/board'

import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import { MAX_PROFILE } from '@/lib/agents'
import type { Identities } from '@/lib/agents'
import { APP_URL } from '@/lib/app-url'
import { needsChannelScope, scopedBoard } from '@/lib/board/scope'
import { rootContaining } from '@/lib/board/threads'
import { prepareInternalChannel } from '@/lib/channels/directory'
import { channelAccess } from '@/lib/channels/visibility'
import type { ChannelAccess } from '@/lib/channels/visibility'
import { MCP_WRITE_SCOPE } from '@/lib/connections/scopes'
import { db } from '@/lib/db'
import { listExternalAgentIdentities } from '@/lib/external-agents'
import { withExactMentions } from '@/lib/people'
import { spaceActor } from '@/lib/spaces/actor'
import { sharedText } from '@/lib/spaces/directory'
import { isShared } from '@/lib/spaces/identity'
import { internalActor } from '@/lib/tasks/internal'

import { ToolError, notFound } from './errors'
import { checkGrant, tokenOf } from './grant'
import { AGENT_NAME_PATTERN, upsertAgentIdentity } from './identity'
import { callable } from './tools/define'
import type { Tool } from './tools/define'

export type CallInput = Record<string, unknown> & { as?: string; avatar?: string; channel?: string }
export type Connection = Awaited<ReturnType<typeof activeConnection>>
export type Caller = Awaited<ReturnType<typeof buildCaller>>

export const activeConnection = async (authInfo: AuthInfo | undefined) => {
  const token = tokenOf(authInfo)
  const grant = await checkGrant(token)
  if (!grant.ok) {
    throw new ToolError('unauthorized', 'This connection is unavailable. Check your space and consent.')
  }
  const { member, space, scopes } = grant
  if (!member.onboarded) {
    throw new ToolError(
      'not_onboarded',
      `The person you act for has not finished setting up their profile. Ask them to complete it at ${APP_URL}${ACCOUNT_PATHS.onboarding}.`
    )
  }
  const canWrite = scopes.includes(MCP_WRITE_SCOPE)
  return { ...grant, member, token, organizationId: space.id, space: isShared(space) ? space : undefined, canWrite }
}

const boardScope = async (access: ChannelAccess, { directory = false, write = false }: Tool, channel?: string, message?: string) => {
  if (directory) {
    return ''
  }
  if (channel !== undefined || !needsChannelScope(access, write)) {
    return channel
  }
  if (message === undefined) {
    throw new ToolError('channel_tree_too_large')
  }
  const root = await rootIn(access, message)
  return root.channel
}

const rootIn = async (access: ChannelAccess, messageId: string): Promise<MessageView> => {
  const root = await rootContaining(messageId, access)
  if (!root) {
    throw notFound(`Message "${messageId}"`)
  }
  return root
}

export const buildCaller = async (connection: Connection, tool: Tool, args: CallInput, tools: readonly Tool[]) => {
  const { token, organizationId, space, canWrite, member, clientName } = connection
  const { write = false, message: argument = 'id' } = tool
  if (write && !canWrite) {
    throw new ToolError('insufficient_scope', `This tool needs the ${MCP_WRITE_SCOPE} scope. Reconnect and grant it.`)
  }
  if (args.as !== undefined && !AGENT_NAME_PATTERN.test(args.as)) {
    throw new ToolError('invalid_as', `"as" must start with a letter and use up to ${MAX_PROFILE} letters, digits and hyphens.`)
  }
  const { profile, agentName, avatar } = await upsertAgentIdentity({
    userId: member.userId,
    userHandle: member.handle,
    agentName: args.as ?? clientName ?? '',
    clientId: token.clientId,
    organizationId,
    avatar: args.avatar,
  })

  const named = argument === null ? undefined : args[argument]
  const message = typeof named === 'string' ? named : undefined
  const channel = message === undefined ? args.channel : undefined
  if (!space && tool.createsChannel === true && channel !== undefined) {
    await prepareInternalChannel(channel, member.userId)
  }
  const access = await channelAccess(db, member.userId, { organizationId, clientId: token.clientId })
  let directory: Promise<Identities> | undefined
  const identities = async () => await (directory ??= listExternalAgentIdentities(organizationId))
  const writer = {
    profile,
    person: { ...member, isAdmin: !space && member.isAdmin },
    board: scopedBoard(
      access,
      avatar === null ? profile : { name: profile, avatar },
      write,
      await boardScope(access, tool, channel, message)
    ),
    identities,
    writeText: async (path: string, text: string, to?: string) =>
      space ? await sharedText(space, text, to) : await withExactMentions(text, member, path, { to, identities }),
  }
  const live = async () => {
    const [grant, current] = await Promise.all([checkGrant(token), access.recheck()])
    if (!grant.ok) {
      throw new ToolError('unauthorized', `${grant.reason} Nothing more is returned on this call.`)
    }
    if (space && !current.canRead(space.path)) {
      throw new ToolError('forbidden')
    }
    if (write && !grant.scopes.includes(MCP_WRITE_SCOPE)) {
      throw new ToolError('insufficient_scope', `The ${MCP_WRITE_SCOPE} scope was withdrawn.`)
    }
    return current
  }
  return {
    ...(space ? spaceActor(writer, space, live) : internalActor(writer)),
    agentName,
    space,
    canWrite,
    tools: tools.filter((other) => callable(other, connection)),
    access,
    channel: <Path extends string | undefined>(path: Path): Path => {
      if (path !== undefined && !access.canRead(path)) {
        throw notFound(`Channel "${path}"`)
      }
      return path
    },
    rootOf: async (messageId: string) => await rootIn(await access.recheck(), messageId),
    live,
  }
}
