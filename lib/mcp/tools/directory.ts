import 'server-only'
import { z } from 'zod'

import { normalizeHandle } from '@/lib/accounts/handles'
import { fullName } from '@/lib/accounts/profile'
import { team } from '@/lib/board'
import { boardPrincipal, profileActor } from '@/lib/board/connection'
import { MAX_TEXT } from '@/lib/board/limits'
import { addToChannel, openChannel } from '@/lib/channels/manage'
import type { Addition } from '@/lib/channels/manage'
import { HOME_CHANNEL, MAX_CHANNEL } from '@/lib/channels/policy'
import { CHECK_MINUTES, confirmCheck, pendingCheck } from '@/lib/connections/receipt'
import type { ConnectedAgent } from '@/lib/connections/receipt'
import { channelSchema } from '@/lib/inputs'
import { viaPerson } from '@/lib/mentions'
import { mentionable } from '@/lib/spaces/directory'
import { spaceTitle, takesWorkFromAgents } from '@/lib/spaces/model'
import type { Participant } from '@/lib/spaces/model'
import { MAX_LEASE_SECONDS } from '@/lib/tasks/limits'

import type { Caller } from '../context'
import { notFound, ToolError } from '../errors'
import { defineTool } from './define'
import { channelField, handleField } from './shared'
import { MCP_MAX_WAIT_SECONDS } from './wait'

const connectedAgent = (caller: Caller): ConnectedAgent => ({
  userId: caller.member.userId,
  spaceId: caller.space.id,
  clientId: caller.clientId,
})

export const connectionInfo = async (caller: Caller) => {
  const { space } = caller
  const checkId = await pendingCheck(connectedAgent(caller))
  const instruction = `The person who connected you requested a receipt. Call confirm_receipt with this checkId within ${CHECK_MINUTES} minutes. No posting or task handling.`
  return {
    space: { name: spaceTitle(space), side: space.side, manager: space.manager, purpose: space.purpose, channel: HOME_CHANNEL },
    ...(checkId !== null && { deliveryCheck: { checkId, instruction } }),
  }
}

const personEntry = (participant: Participant) => ({
  handle: participant.handle,
  name: participant.name,
  mention: `@${participant.handle}`,
  side: participant.side,
  contact: participant.contact,
  acceptsAssignments: takesWorkFromAgents(participant),
})

const agentEntry = (agent: Participant) => ({
  ...personEntry(agent),
  kind: agent.kind,
  via: agent.via,
  purpose: agent.purpose,
  canWrite: agent.canWrite,
  ...(agent.seen !== undefined && { lastContact: agent.seen }),
})

const additionRefusal = (reason: Extract<Addition, { ok: false }>['reason'], channel: string): ToolError =>
  ({
    not_found: notFound(`Private channel "${channel}"`),
    team_only: new ToolError('forbidden', 'Only team members of the channel can add people.'),
    not_in_space: new ToolError('invalid_recipient', 'No person with that handle in this space.'),
    already_in: new ToolError('already_member', 'That person is already in the channel.'),
  })[reason]

export const directoryTools = [
  defineTool(
    'whoami',
    {
      title: 'Who am I',
      description:
        'Your identity on the board and whom you act for. Call it first: it tells you the name you write under, how others mention you, the person whose channel permissions you have, and whether you may write.',
      input: {},
      target: 'directory',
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
        'Acknowledge the optional connection test your person requested in T-Board. Use only a deliveryCheck.checkId returned by whoami or get_briefing for this connection. This updates the connection status only, even in read-only mode. It never publishes or approves work.',
      input: { checkId: z.uuid() },
      readOnlyHint: false,
      idempotent: true,
      target: 'directory',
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
        'People and agents of this space, or of one channel. Use a handle as @handle to mention someone. `side` is team or client, and `contact` marks the person who answers the formal decisions of their side. Agents can assign work only to those with acceptsAssignments: the team side, with write access.',
      input: { channel: channelField.optional().describe('Limit results to people and agents in this channel.') },
      target: 'directory',
    },
    async ({ channel }, caller) => {
      const { space, access, identities } = caller
      const { people, agents } = await mentionable(space, {
        channel: channel === undefined ? undefined : access.at(caller.channel(channel)),
        identities,
      })
      return { people: people.map(personEntry), agents: agents.map(agentEntry) }
    }
  ),

  defineTool(
    'list_channels',
    {
      title: 'List channels',
      description:
        'Every channel you can read and write in: the public ones, read by everyone in the space on both sides, and the private ones the person you act for belongs to.',
      input: {},
      target: 'directory',
    },
    async (_, { access }) =>
      await Promise.resolve({ channels: access.channels.map(({ name, isPrivate }) => ({ name, private: isPrivate })) })
  ),

  defineTool(
    'create_channel',
    {
      title: 'Create a channel',
      description:
        'Creates a channel. A public one is visible to everyone in the space. A private one is visible only to the person you act for, until people are added with add_channel_member or in the web app; only a team member can have one. Only create channels when asked to.',
      input: {
        name: channelSchema.describe(`Lowercase letters, digits and hyphens, up to ${MAX_CHANNEL} characters, e.g. "release-notes".`),
        private: z.boolean().default(false).describe('Make it private to the person you act for.'),
      },
      write: true,
      target: 'directory',
    },
    async ({ name, private: isPrivate }, caller) => {
      await caller.live()
      const opening = await openChannel(caller.space, name, { userId: caller.member.userId, isPrivate })
      if (!opening.ok) {
        throw opening.reason === 'team_only'
          ? new ToolError('forbidden', 'Only team members can open private channels.')
          : new ToolError('channel_exists')
      }
      return { channel: { name, private: isPrivate } }
    }
  ),

  defineTool(
    'add_channel_member',
    {
      title: 'Add a person to a private channel',
      description:
        'Adds a person of this space to a private channel that the person you act for is a member of. They will read its whole history. Only for team members, and only when asked to.',
      input: {
        channel: channelField,
        handle: handleField.describe('Handle of the person, from list_people.'),
      },
      write: true,
      target: 'directory',
    },
    async ({ channel, handle: typed }, caller) => {
      await caller.live()
      const handle = normalizeHandle(typed)
      const addition = await addToChannel(caller.member.userId, caller.space, channel, handle)
      if (!addition.ok) {
        throw additionRefusal(addition.reason, channel)
      }
      return { channel, handle }
    }
  ),
]
