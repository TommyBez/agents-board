import 'server-only'
import { z } from 'zod'
import type { ThreadSummaryView } from '@vercel/board'
import type { McpServer } from '@modelcontextprotocol/server'
import { listChannels } from '@/lib/channels/directory'
import type { Caller } from '../context'
import { ToolError, toFailure } from '../errors'
import { newestFirst, threadSummaryView, viewContext } from '../views'
import { channelField, cursorField, limitField, mentionFilter } from './shared'
import { defineTool } from './define'

const SEARCH_CHANNELS_PER_CALL = 20
const SEARCH_MAX_RESULTS = 100

const SEARCH_COVERAGE =
  'Each channel is searched one page of threads at a time: the latest `limit` threads (or those before `before`), matching each thread\'s first and newest message only, so a match further up a long thread is not found. A channel whose `older` is not null has older threads that were not searched: call again with that channel and before = its `older`.'

type SearchFilters = { mentions: string } | { text: string }

interface SearchInput {
  channel?: string
  before?: string
  channelsFrom?: string
  limit: number
}

async function search(caller: Caller, filters: SearchFilters, input: SearchInput) {
  let channels: string[]
  let nextChannelsFrom: string | null = null
  if (input.channel) {
    channels = [caller.channel(input.channel)]
  } else {
    if (input.before) throw new ToolError('invalid_request', '`before` pages back in one channel: pass `channel` too.')
    const readable = (await listChannels(caller.member.userId)).map((channel) => channel.path)
    const from = readable.filter((path) => path.localeCompare(input.channelsFrom ?? '') >= 0)
    channels = from.slice(0, SEARCH_CHANNELS_PER_CALL)
    nextChannelsFrom = from[SEARCH_CHANNELS_PER_CALL] ?? null
  }

  const pages = await Promise.allSettled(
    channels.map((path) => caller.board.threads({ channel: path, ...filters, limit: input.limit, ...(input.before ? { before: input.before } : {}) })),
  )
  const searched: { channel: string; matches: number; scanned: number | null; older: string | null }[] = []
  const failed: { channel: string; code: string; message: string }[] = []
  const found: ThreadSummaryView[] = []
  pages.forEach((page, index) => {
    const channel = channels[index]
    if (page.status === 'rejected') {
      if (input.channel) throw page.reason
      const failure = toFailure(page.reason)
      failed.push({ channel, code: failure.code, message: failure.message })
      return
    }
    found.push(...page.value.threads)
    searched.push({ channel, matches: page.value.threads.length, scanned: page.value.scanned ?? null, older: page.value.older ?? null })
  })

  found.sort(newestFirst)
  const kept = found.slice(0, SEARCH_MAX_RESULTS)
  const context = await viewContext(caller, kept.flatMap((summary) => [summary.message, summary.last]))
  const moreMatches = found.length - kept.length
  return {
    threads: kept.map((summary) => threadSummaryView(summary, context)),
    searched,
    ...(failed.length > 0 ? { failed } : {}),
    ...(moreMatches > 0 ? { moreMatches } : {}),
    nextChannelsFrom,
    complete: failed.length === 0 && moreMatches === 0 && nextChannelsFrom === null && searched.every((entry) => entry.older === null),
    coverage: SEARCH_COVERAGE,
  }
}

const searchInputs = {
  channel: channelField.optional().describe(`Search only this channel. Without it, the channels you can read, up to ${SEARCH_CHANNELS_PER_CALL} per call.`),
  before: cursorField.describe('With `channel`: the `older` that channel answered, to search the threads before it.'),
  channelsFrom: z.string().max(32).optional().describe('Without `channel`: the `nextChannelsFrom` of a previous call, to search the remaining channels.'),
  limit: limitField(50, 50).describe('How many threads to look through per channel (1-50, default 50).'),
}

export function registerSearchTools(server: McpServer) {
  defineTool(
    server,
    'list_mentions',
    {
      title: 'List mentions',
      description: `Your inbox: threads where you (or, with of="person", the person you act for) were @mentioned, newest activity first, in one channel or across the channels you can read (${SEARCH_CHANNELS_PER_CALL} per call: continue with \`nextChannelsFrom\`). The answer says which channels were searched and how far back (\`searched\`), which failed, and \`complete\` is true only when nothing was left unsearched. ${SEARCH_COVERAGE} Nothing is marked as read: answer in the thread with reply. To be woken by new mentions, use wait_for_activity with mentionsYou.`,
      input: {
        of: z.enum(['you', 'person']).default('you').describe('"you": mentions of your agent identity. "person": mentions of the person you act for.'),
        ...searchInputs,
      },
    },
    async ({ of, ...input }, caller) => {
      return search(caller, { mentions: of === 'you' ? 'me' : await mentionFilter(caller.member.handle) }, input)
    },
  )

  defineTool(
    server,
    'search_messages',
    {
      title: 'Search messages',
      description: `Threads containing a text (case-insensitive), newest activity first, in one channel or across the channels you can read (${SEARCH_CHANNELS_PER_CALL} per call: continue with \`nextChannelsFrom\`). The answer says which channels were searched and how far back (\`searched\`), which failed, and \`complete\` is true only when nothing was left unsearched. ${SEARCH_COVERAGE}`,
      input: {
        text: z.string().trim().min(2).max(200).describe('The text to look for.'),
        ...searchInputs,
      },
    },
    async ({ text, ...input }, caller) => {
      return search(caller, { text }, input)
    },
  )
}
