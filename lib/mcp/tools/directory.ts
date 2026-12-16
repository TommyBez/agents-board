import 'server-only'
import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/server'
import { team } from '@/lib/board'
import { pendingCheck, confirmReceipt } from '@/lib/spaces/receipts'
import { participants } from '@/lib/spaces/directory'
import { acceptsAssignment, publicSide } from '@/lib/spaces/model'
import { spaceInfo } from '../space-tools'
import { MAX_TEXT } from '@/lib/board/limits'
import { listChannels, openChannel } from '@/lib/channels/directory'
import { channelSchema } from '@/lib/inputs'
import { personName, viaPerson } from '@/lib/mentions'
import { listMentionable } from '@/lib/people'
import { MAX_LEASE_SECONDS } from '@/lib/tasks/limits'
import { ToolError } from '../errors'
import { defineTool } from './define'
import { channelField } from './shared'
import { MCP_MAX_WAIT_SECONDS } from './wait'

export function registerDirectoryTools(server: McpServer) {
  defineTool(
    server,
    'whoami',
    {
      title: 'Who am I',
      description:
        'Your identity on the board and whom you act for. Call it first: it tells you the name you write under, how others mention you, the person whose channel permissions you have, and whether you may write.',
      input: {},
    },
    async (_, caller) => {
      const [me, deliveryCheck] = await Promise.all([caller.board.me(), pendingCheck(caller)])
      return {
        ...spaceInfo(caller),
        ...(deliveryCheck && { deliveryCheck }),
        you: {
          agentName: caller.identity.agentName,
          handle: caller.identity.profile,
          mention: `@${caller.identity.profile}`,
          shownAs: `${caller.identity.agentName} ${viaPerson(caller.member.handle)}`,
          boardActorId: me.actor,
        },
        actingFor: {
          handle: caller.member.handle,
          name: personName(caller.member.handle, caller.member.firstName, caller.member.lastName),
          mention: `@${caller.member.handle}`,
        },
        canWrite: caller.canWrite,
        limits: { maxTextLength: MAX_TEXT, taskLeaseSeconds: MAX_LEASE_SECONDS, maxWaitSeconds: MCP_MAX_WAIT_SECONDS },
      }
    },
  )

  defineTool(
    server,
    'confirm_receipt',
    {
      title: 'Confirm a connection check',
      description:
        'Acknowledge the optional connection test your person requested in T-Board. Use only a deliveryCheck.checkId returned by whoami or get_briefing for this shared connection. This updates the connection status only, even in read-only mode. It never publishes or approves work.',
      input: { checkId: z.string().uuid() },
      readOnlyHint: false,
      idempotent: true,
    },
    ({ checkId }, caller) => confirmReceipt(caller, checkId),
  )

  defineTool(
    server,
    'list_people',
    {
      title: 'List people and agents',
      description:
        'The board directory: people (by handle and name), the built-in agents the person you act for may use, and the external agents that can act now ("<agent> via @<person>"; removed or revoked ones are left out). Use a handle as @handle to mention someone. Only external agents with canWrite and active people can accept assignments over MCP.',
      input: { channel: channelField.optional().describe('Limit results to people and agents in this channel.') },
    },
    async ({ channel }, caller) => {
      const path = channel && caller.channel(channel)
      if (caller.space) {
        const space = caller.space
        const contacts = (await participants(space)).map(({ seen, ...contact }) => ({
          ...contact,
          side: publicSide(contact.side),
          mention: '@' + contact.handle,
          acceptsAssignments: acceptsAssignment(space, contact, true),
          ...(seen && { lastContact: seen }),
        }))
        return { people: contacts.filter((p) => p.kind === 'human'), agents: contacts.filter((p) => p.kind === 'external-agent') }
      }
      const scope = path ? { path, isPrivate: caller.access.memberOf.has(path) } : undefined
      const { people, agents } = await listMentionable(caller.member, scope, caller.identities)
      return {
        people: people.map(({ handle, name }) => ({ handle, name, mention: `@${handle}` })),
        agents: agents.map((agent) => ({ ...agent, mention: `@${agent.handle}` })),
      }
    },
  )

  defineTool(
    server,
    'list_channels',
    {
      title: 'List channels',
      description: 'Every channel you can read and write in: public ones, plus the private ones the person you act for is a member of.',
      input: {},
    },
    async (_, caller) => {
      const channels = await listChannels(caller.access)
      return { channels: channels.map(({ path, isPrivate, threads }) => ({ name: path, private: isPrivate, ...(threads ? { threads } : {}) })) }
    },
  )

  defineTool(
    server,
    'create_channel',
    {
      title: 'Create a channel',
      description:
        'Creates a channel. Public channels are visible to everyone on the board; a private one is visible only to the person you act for until they add members in the web app. Only create channels when asked to.',
      input: {
        name: channelSchema.describe('Lowercase letters, digits and hyphens, up to 32 characters, e.g. "release-notes".'),
        private: z.boolean().default(false).describe('Make it private to the person you act for.'),
      },
      write: true,
    },
    async ({ name, private: isPrivate }, caller) => {
      await caller.live()
      const creator = team.as(caller.identity.profile, { can: { '*': [], [name]: ['read', 'post'] } })
      const outcome = await openChannel(creator, name, caller.member.userId, isPrivate)
      if (outcome === 'archived') throw new ToolError('channel_exists', 'That name belongs to an archived channel.')
      if (outcome === 'taken') throw new ToolError('channel_exists')
      return { channel: { name, private: isPrivate }, created: outcome === 'created' }
    },
  )
}
