import 'server-only'
import type { Board, ThreadSummaryView } from '@vercel/board'

import { asBoardError } from '@/lib/board/errors'
import { MIN_SEARCH_TEXT } from '@/lib/board/limits'
import type { ChannelAccess } from '@/lib/channels/visibility'
import type { Page } from '@/lib/types'

export interface SearchPage extends Page<{ id: string; channel: string; text: string; author: string; replies: number; at: string }> {
  channelRequired?: boolean
  partial?: boolean
  failedChannels?: string[]
}

export const validSearchScope = (input: { channel?: string; before?: string; channelsFrom?: string; text?: string }): boolean => {
  if (input.channelsFrom !== undefined) {
    return input.channel === undefined && input.before === undefined
  }
  return input.before === undefined || input.channel !== undefined || input.text === undefined || input.text.length >= MIN_SEARCH_TEXT
}

export const newestFirst = (a: ThreadSummaryView, b: ThreadSummaryView) =>
  (b.last ?? b.message).createdAt.localeCompare((a.last ?? a.message).createdAt)

type ThreadQuery = ({ mentions: string } | { text: string }) & {
  channel?: string
  before?: string
  channelsFrom?: string
  limit: number
}

interface Coverage {
  channel: string
  matches: number
  scanned: number | null
  older: string | null
}
interface SearchResult {
  threads: ThreadSummaryView[]
  older: string | null
  scanned?: number
  searched: Coverage[]
  failed: { channel: string; error: unknown }[]
  moreMatches: number
  nextChannelsFrom: string | null
  partial: boolean
  complete: boolean
}

const MAX_RESULTS = 100

const searchByChannel = async (
  board: Board,
  access: ChannelAccess,
  { channelsFrom, ...query }: ThreadQuery,
  channelsPerPage: number
): Promise<SearchResult> => {
  const remaining = access.channels.filter(({ name }) => channelsFrom === undefined || name.localeCompare(channelsFrom) >= 0)
  const channels = remaining.slice(0, channelsPerPage)
  const pages = await Promise.allSettled(channels.map(async ({ path }) => await board.threads({ ...query, channel: path })))
  const live = await access.recheck()
  const nextChannelsFrom = remaining.slice(channelsPerPage).find(({ path }) => live.canRead(path))?.name ?? null
  const searched: Coverage[] = []
  const failed: SearchResult['failed'] = []
  const found: ThreadSummaryView[] = []
  for (const [index, page] of pages.entries()) {
    const { path, name: channel } = channels[index]
    if (!live.canRead(path)) {
      continue
    }
    if (page.status === 'rejected') {
      failed.push({ channel, error: page.reason })
      continue
    }
    const matches = page.value.threads.filter(({ message }) => message.channel === path)
    found.push(...matches)
    searched.push({ channel, matches: matches.length, scanned: page.value.scanned ?? null, older: page.value.older ?? null })
  }

  const threads = found.toSorted(newestFirst).slice(0, MAX_RESULTS)
  const moreMatches = found.length - threads.length
  const partial = failed.length > 0 || moreMatches > 0 || searched.some((entry) => entry.older !== null || entry.scanned !== null)
  return {
    threads,
    older: null,
    searched,
    failed,
    moreMatches,
    nextChannelsFrom,
    partial,
    complete: !partial && nextChannelsFrom === null,
  }
}

export const searchThreads = async (
  board: Board,
  access: ChannelAccess,
  input: ThreadQuery,
  channelsPerPage = 20
): Promise<SearchResult> => {
  const { channelsFrom, ...query } = input
  if (query.channel !== undefined || (channelsFrom === undefined && ('mentions' in query || query.text.length >= MIN_SEARCH_TEXT))) {
    try {
      const page = await board.threads(query)
      const live = await access.recheck()
      const threads = page.threads.filter(({ message }) => live.canRead(message.channel)).toSorted(newestFirst)
      const older = page.older ?? null
      const partial = page.scanned !== undefined
      return {
        threads,
        older,
        scanned: page.scanned,
        searched: [
          {
            channel: query.channel === undefined ? '*' : access.at(query.channel).name,
            matches: threads.length,
            scanned: page.scanned ?? null,
            older,
          },
        ],
        failed: [],
        moreMatches: 0,
        nextChannelsFrom: null,
        partial,
        complete: !partial && older === null,
      }
    } catch (error) {
      if (query.channel !== undefined || query.before !== undefined || asBoardError(error)?.code !== 'not_supported') {
        throw error
      }
    }
  }

  return await searchByChannel(board, access, input, channelsPerPage)
}
