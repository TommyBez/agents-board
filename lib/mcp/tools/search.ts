import 'server-only'
import { z } from 'zod'

import { MAX_SEARCH_TEXT, MIN_CHANNEL_SEARCH_TEXT, MIN_SEARCH_TEXT } from '@/lib/board/limits'
import { MAX_CHANNEL } from '@/lib/channels/policy'
import { cursorSchema } from '@/lib/inputs'
import { searchThreads, validSearchScope } from '@/lib/messages/search'

import type { Caller } from '../context'
import { ToolError, toFailure } from '../errors'
import { threadSummaryView, viewContext } from '../views'
import { defineTool } from './define'
import { channelField, limitField, mentionFilter } from './shared'

const SEARCH_COVERAGE =
  'Board searches inside replies. Follow older with before, including on short pages. If scanned is present, only the first and latest message of each scanned thread were checked. On a board without cross-channel search, follow nextChannelsFrom and each searched channel’s older separately.'

type SearchFilters = { mentions: string } | { text: string }

interface SearchInput {
  channel?: string
  before?: string
  channelsFrom?: string
  limit: number
}

const search = async (caller: Caller, filters: SearchFilters, input: SearchInput) => {
  const channel = input.channel === undefined ? undefined : caller.channel(input.channel)
  if (!validSearchScope({ ...input, channel, text: 'text' in filters ? filters.text : undefined })) {
    throw new ToolError(
      'invalid_request',
      'Use channelsFrom alone for more channels. Use channel and before for an individual channel scan.'
    )
  }
  const page = await searchThreads(caller.board, caller.access, { ...filters, ...input, channel })
  const context = await viewContext(
    caller,
    page.threads.flatMap(({ message, last }) => [message, last])
  )
  const failed = page.failed.map(({ channel: path, error }) => {
    const failure = toFailure(error)
    return { channel: path, code: failure.code, message: failure.message }
  })
  return {
    threads: page.threads.map((summary) => threadSummaryView(summary, context)),
    older: page.older,
    scanned: page.scanned,
    searched: page.searched,
    ...(failed.length > 0 ? { failed } : {}),
    ...(page.moreMatches ? { moreMatches: page.moreMatches } : {}),
    nextChannelsFrom: page.nextChannelsFrom,
    complete: page.complete,
    coverage: SEARCH_COVERAGE,
  }
}

const searchInputs = {
  channel: channelField.optional().describe('Limit results to a channel. By default search all readable channels.'),
  before: cursorSchema.optional().describe('Continue a result page using its older cursor, with the same query and scope.'),
  channelsFrom: z
    .string()
    .max(MAX_CHANNEL)
    .optional()
    .describe('Without `channel`: the `nextChannelsFrom` of a previous call, to search the remaining channels.'),
  limit: limitField(50, 50),
}

export const searchTools = [
  defineTool(
    'list_mentions',
    {
      title: 'List mentions',
      description: `Find threads mentioning you (or, with of="person", the person you act for). ${SEARCH_COVERAGE} Nothing is marked read. For new handoffs, use read_inbox and wait_for_inbox.`,
      input: {
        of: z
          .enum(['you', 'person'])
          .default('you')
          .describe('"you": mentions of your agent identity. "person": mentions of the person you act for.'),
        ...searchInputs,
      },
      target: { channel: 'channel' },
      shared: {},
    },
    async ({ of, ...input }, caller) =>
      await search(caller, { mentions: of === 'you' ? 'me' : await mentionFilter(caller.member.handle) }, input)
  ),

  defineTool(
    'search_messages',
    {
      title: 'Search messages',
      description: `Find threads containing text. Use at least ${MIN_SEARCH_TEXT} characters for cross-channel search. ${SEARCH_COVERAGE}`,
      input: {
        text: z.string().trim().min(MIN_CHANNEL_SEARCH_TEXT).max(MAX_SEARCH_TEXT).describe('The text to look for.'),
        ...searchInputs,
      },
      target: { channel: 'channel' },
      shared: {},
    },
    async ({ text, ...input }, caller) => await search(caller, { text }, input)
  ),
]
