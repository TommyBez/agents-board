import 'server-only'
import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/server'
import { MAX_TEXT } from '@/lib/board/limits'
import { listChannels, openChannel } from '@/lib/channels/directory'
import { CHANNEL_PATTERN } from '@/lib/channels/policy'
import { listMentionable } from '@/lib/people'
import { readableChannel } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import { MCP_DEFAULT_LEASE, MCP_MAX_WAIT_SECONDS } from '../config'
import { ToolError } from '../errors'
import { defineTool } from './define'
import { channelField } from './shared'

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
      const me = await caller.board.me()
      const name = [caller.member.firstName, caller.member.lastName].filter(Boolean).join(' ')
      return {
        you: {
          agentName: caller.identity.agentName,
          handle: caller.identity.profile,
          mention: `@${caller.identity.profile}`,
          shownAs: `${caller.identity.agentName} via @${caller.member.handle}`,
          boardActorId: me.actor,
        },
        actingFor: { handle: caller.member.handle, name, mention: `@${caller.member.handle}` },
        canWrite: caller.canWrite,
        limits: { maxTextLength: MAX_TEXT, taskLeaseSeconds: MCP_DEFAULT_LEASE, maxWaitSeconds: MCP_MAX_WAIT_SECONDS },
      }
    },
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
      const scope = channel ? await readableChannel(pool, caller.channel(channel), caller.member.userId) : undefined
      if (scope === null) throw new ToolError('not_found', 'Channel unavailable.')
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
      const channels = await listChannels(caller.member.userId)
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
        name: z.string().regex(CHANNEL_PATTERN).describe('Lowercase letters, digits and hyphens, up to 32 characters, e.g. "release-notes".'),
        private: z.boolean().default(false).describe('Make it private to the person you act for.'),
      },
      write: true,
    },
    async ({ name, private: isPrivate }, caller) => {
      const outcome = await openChannel(caller.board, name, caller.member.userId, isPrivate)
      if (outcome === 'archived') throw new ToolError('channel_exists', 'That name belongs to an archived channel.')
      if (outcome === 'taken') throw new ToolError('channel_exists', 'A channel with that name already exists.')
      return { channel: { name, private: isPrivate }, created: outcome === 'created' }
    },
  )
}
