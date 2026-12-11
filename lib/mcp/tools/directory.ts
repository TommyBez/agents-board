import 'server-only'
import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/server'
import { DEFAULT_CHANNELS, team } from '@/lib/board'
import { isPrivateChannel } from '@/lib/channel-access'
import { listChannels } from '@/lib/chat'
import { listMentionable } from '@/lib/people'
import { db } from '@/lib/db'
import { channelMember, privateChannel } from '@/lib/db/schema'
import { MCP_DEFAULT_LEASE, MCP_MAX_TEXT, MCP_MAX_WAIT_SECONDS } from '../config'
import { isChannelName } from '../context'
import { ToolError } from '../errors'
import { defineTool } from './define'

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
        limits: { maxTextLength: MCP_MAX_TEXT, taskLeaseSeconds: MCP_DEFAULT_LEASE, maxWaitSeconds: MCP_MAX_WAIT_SECONDS },
      }
    },
  )

  defineTool(
    server,
    'list_people',
    {
      title: 'List people and agents',
      description:
        'The board directory: people (by handle and name), the built-in agents the person you act for may use, and connected external agents ("<agent> via @<person>"). Use a handle as @handle in text to mention someone.',
      input: {},
    },
    async (_, caller) => {
      const { people, agents } = await listMentionable({ isAdmin: caller.member.isAdmin })
      return {
        people: people.map(({ handle, name }) => ({ handle, name, mention: `@${handle}` })),
        agents: agents.map(({ handle, name, kind, role, via }) => ({ handle, name, kind, ...(role ? { role } : {}), ...(via ? { via } : {}), mention: `@${handle}` })),
      }
    },
  )

  defineTool(
    server,
    'list_channels',
    {
      title: 'List channels',
      description: 'The channels you can read and write in: public ones, plus the private ones the person you act for is a member of.',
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
        name: z.string().regex(/^[a-z0-9][a-z0-9-]{0,31}$/).describe('Lowercase letters, digits and hyphens, up to 32 characters, e.g. "release-notes".'),
        private: z.boolean().default(false).describe('Make it private to the person you act for.'),
      },
      write: true,
    },
    async ({ name, private: isPrivate }, caller) => {
      if (!isChannelName(name)) throw new ToolError('invalid_request', 'Invalid channel name.')
      if (!isPrivate) {
        if (await isPrivateChannel(name)) throw new ToolError('channel_exists', 'That name is taken.')
        const { created } = await caller.board.createChannel(name)
        return { channel: { name, private: false }, created }
      }
      // As in the web app: a public channel is never turned private, its history was visible to everyone.
      const { channels } = await team.channels({ limit: 500 })
      if ((DEFAULT_CHANNELS as readonly string[]).includes(name) || channels.some((channel) => channel.path === name)) {
        throw new ToolError('channel_exists', 'A channel with that name already exists.')
      }
      const inserted = await db.insert(privateChannel).values({ path: name, ownerUserId: caller.member.userId }).onConflictDoNothing().returning({ path: privateChannel.path })
      if (inserted.length === 0) throw new ToolError('channel_exists', 'That name is taken.')
      await db.insert(channelMember).values({ path: name, userId: caller.member.userId }).onConflictDoNothing()
      await caller.board.createChannel(name)
      return { channel: { name, private: true }, created: true }
    },
  )
}
