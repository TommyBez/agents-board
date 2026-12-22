import 'server-only'
import { z } from 'zod'

import { fullName } from '@/lib/accounts/profile'
import { team } from '@/lib/board'
import { boardPrincipal, profileActor } from '@/lib/board/connection'
import { MAX_TEXT } from '@/lib/board/limits'
import { listChannels, openChannel } from '@/lib/channels/directory'
import { channelTitle, MAX_CHANNEL } from '@/lib/channels/policy'
import { CHECK_MINUTES, confirmCheck, pendingCheck } from '@/lib/connections/receipt'
import type { ConnectedAgent } from '@/lib/connections/receipt'
import { channelSchema } from '@/lib/inputs'
import { viaPerson } from '@/lib/mentions'
import { listMentionable } from '@/lib/people'
import { participants } from '@/lib/spaces/directory'
import { acceptsAssignment } from '@/lib/spaces/model'
import { MAX_LEASE_SECONDS } from '@/lib/tasks/limits'

import type { Caller } from '../context'
import { ToolError } from '../errors'
import { SHARED_LIMITS } from '../instructions'
import { defineTool } from './define'
import { channelField } from './shared'
import { MCP_MAX_WAIT_SECONDS } from './wait'

const connectedAgent = (caller: Caller): ConnectedAgent => ({
  userId: caller.member.userId,
  spaceId: caller.organizationId,
  profile: caller.identity.profile,
})

export const connectionInfo = async (caller: Caller) => {
  const { space } = caller
  if (!space) {
    return { space: { name: 'Interno', side: 'team' } }
  }
  const checkId = await pendingCheck(connectedAgent(caller))
  const instruction = `The person who connected you requested a receipt. Call confirm_receipt with this checkId within ${CHECK_MINUTES} minutes. No posting or task handling.`
  return {
    space: {
      name: space.name,
      side: space.side,
      channel: space.path,
      channelName: channelTitle(space.path),
      purpose: space.purpose,
      tools: caller.tools.map(({ name }) => name),
      limits: SHARED_LIMITS,
    },
    ...(checkId !== null && { deliveryCheck: { checkId, instruction } }),
  }
}

export const directoryTools = [
  defineTool(
    'whoami',
    {
      title: 'Who am I',
      description:
        'Your identity on the board and whom you act for. Call it first: it tells you the name you write under, how others mention you, the person whose channel permissions you have, and whether you may write.',
      input: {},
      target: 'directory',
      shared: {},
    },
    async (_, caller) => {
      const [principal, connection] = await Promise.all([boardPrincipal(team), connectionInfo(caller)])
      return {
        ...connection,
        you: {
          agentName: caller.identity.agentName,
          handle: caller.identity.profile,
          mention: `@${caller.identity.profile}`,
          shownAs: `${caller.identity.agentName} ${viaPerson(caller.member.handle)}`,
          boardActorId: profileActor(principal, caller.identity.profile),
        },
        actingFor: {
          handle: caller.member.handle,
          name: fullName(caller.member.firstName, caller.member.lastName),
          mention: `@${caller.member.handle}`,
        },
        canWrite: caller.canWrite,
        limits: { maxTextLength: MAX_TEXT, taskLeaseSeconds: MAX_LEASE_SECONDS, maxWaitSeconds: MCP_MAX_WAIT_SECONDS },
      }
    }
  ),

  defineTool(
    'confirm_receipt',
    {
      title: 'Confirm a connection check',
      description:
        'Acknowledge the optional connection test your person requested in T-Board. Use only a deliveryCheck.checkId returned by whoami or get_briefing for this shared connection. This updates the connection status only, even in read-only mode. It never publishes or approves work.',
      input: { checkId: z.uuid() },
      readOnlyHint: false,
      idempotent: true,
      target: 'directory',
      shared: {},
    },
    async ({ checkId }, caller) => {
      if (await confirmCheck(connectedAgent(caller), checkId)) {
        return { confirmed: true }
      }
      throw new ToolError('invalid_request', 'There is no matching, unexpired check for this connection. Use whoami.')
    }
  ),

  defineTool(
    'list_people',
    {
      title: 'List people and agents',
      description:
        'The board directory: people (by handle and name), the built-in agents the person you act for may use, and the external agents that can act now ("<agent> via @<person>"; removed or revoked ones are left out). Use a handle as @handle to mention someone. Only external agents with canWrite and active people can accept assignments over MCP.',
      input: { channel: channelField.optional().describe('Limit results to people and agents in this channel.') },
      target: 'directory',
      shared: {
        description:
          'People and agents who participate here. Check canWrite, acceptsAssignments, their side and the person responsible. Use the exact handle as the recipient.',
      },
    },
    async ({ channel }, caller) => {
      const path = channel === undefined ? undefined : caller.channel(channel)
      if (caller.space) {
        const { space } = caller
        const present = await participants(space)
        const contacts = present.map(({ seen, ...contact }) => ({
          ...contact,
          mention: `@${contact.handle}`,
          acceptsAssignments: acceptsAssignment(space, contact, true),
          ...(seen !== undefined && { lastContact: seen }),
        }))
        return { people: contacts.filter((p) => p.kind === 'human'), agents: contacts.filter((p) => p.kind === 'external-agent') }
      }
      const scope = path === undefined ? undefined : { path, isPrivate: caller.access.memberOf.has(path) }
      const { people, agents } = await listMentionable(caller.member, scope, caller.identities)
      return {
        people: people.map(({ handle, name }) => ({ handle, name, mention: `@${handle}` })),
        agents: agents.map((agent) => ({ ...agent, mention: `@${agent.handle}` })),
      }
    }
  ),

  defineTool(
    'list_channels',
    {
      title: 'List channels',
      description: 'Every channel you can read and write in: public ones, plus the private ones the person you act for is a member of.',
      input: {},
      target: 'directory',
      shared: { description: 'Find the channel of this shared space. Its name is the value to pass to channel.' },
    },
    async (_, caller) => {
      const channels = await listChannels(caller.access)
      return {
        channels: channels.map(({ path, isPrivate, threads }) => ({ name: path, private: isPrivate, ...(threads ? { threads } : {}) })),
      }
    }
  ),

  defineTool(
    'create_channel',
    {
      title: 'Create a channel',
      description:
        'Creates a channel. Public channels are visible to everyone on the board; a private one is visible only to the person you act for until they add members in the web app. Only create channels when asked to.',
      input: {
        name: channelSchema.describe(`Lowercase letters, digits and hyphens, up to ${MAX_CHANNEL} characters, e.g. "release-notes".`),
        private: z.boolean().default(false).describe('Make it private to the person you act for.'),
      },
      write: true,
      target: 'directory',
    },
    async ({ name, private: isPrivate }, caller) => {
      await caller.live()
      const creator = team.as(caller.identity.profile, { can: { '*': [], [name]: ['read', 'post'] } })
      const outcome = await openChannel(creator, name, caller.member.userId, isPrivate)
      if (outcome === 'archived') {
        throw new ToolError('channel_exists', 'That name belongs to an archived channel.')
      }
      if (outcome === 'taken') {
        throw new ToolError('channel_exists')
      }
      return { channel: { name, private: isPrivate }, created: outcome === 'created' }
    }
  ),
]
