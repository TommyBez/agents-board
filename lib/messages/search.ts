import 'server-only'
import type { Board, ThreadSummaryView } from '@vercel/board'
import { listChannels } from '@/lib/channels/directory'
import type { ChannelAccess } from '@/lib/channels/visibility'
import { asBoardError } from '@/lib/board/errors'
import { MIN_SEARCH_TEXT } from '@/lib/board/limits'

/** `channelsFrom` continues a scan channel by channel; `before` continues one result list. */
export function validSearchScope(input: { channel?: string; before?: string; channelsFrom?: string; text?: string }): boolean {
  if (input.channelsFrom) return !input.channel && !input.before
  return !input.before || Boolean(input.channel) || input.text === undefined || input.text.length >= MIN_SEARCH_TEXT
}

export function newestFirst(a: ThreadSummaryView, b: ThreadSummaryView) {
  return (b.last ?? b.message).createdAt.localeCompare((a.last ?? a.message).createdAt)
}

type ThreadQuery = ({ mentions: string } | { text: string }) & {
  channel?: string
  before?: string
  channelsFrom?: string
  limit: number
}

type Coverage = { channel: string; matches: number; scanned: number | null; older: string | null }
type SearchResult = {
  threads: ThreadSummaryView[]
  older: string | null
  scanned?: number
  searched: Coverage[]
  failed: { channel: string; error: unknown }[]
  moreMatches: number
  nextChannelsFrom: string | null
  /** Some matches can't be reached by following older or nextChannelsFrom. */
  partial: boolean
  complete: boolean
}

const MAX_RESULTS = 100

// Use the Board cursor whenever available. Some managed boards only accept
// channel queries. Their native scans have independent cursors and may only
// match a thread's first and last message. Neither client can assume full coverage.
export async function searchThreads(board: Board, access: ChannelAccess, input: ThreadQuery, channelsPerPage = 20): Promise<SearchResult> {
  const { channelsFrom, ...query } = input
  if (query.channel || (!channelsFrom && ('mentions' in query || query.text.length >= MIN_SEARCH_TEXT))) {
    try {
      const page = await board.threads(query)
      const live = await access.recheck()
      const threads = page.threads
        .filter(({ message }) => live.canRead(message.channel))
        .sort(newestFirst)
      const older = page.older ?? null
      const partial = page.scanned !== undefined
      return {
        threads,
        older,
        scanned: page.scanned,
        searched: [{ channel: query.channel ?? '*', matches: threads.length, scanned: page.scanned ?? null, older }],
        failed: [],
        moreMatches: 0,
        nextChannelsFrom: null,
        partial,
        complete: !partial && older === null,
      }
    } catch (error) {
      // A cross-channel cursor cannot be reused in an individual channel.
      if (query.channel || query.before || asBoardError(error)?.code !== 'not_supported') throw error
    }
  }

  const remaining = (await listChannels(access))
    .map(({ path }) => path)
    .filter((path) => !channelsFrom || path.localeCompare(channelsFrom) >= 0)
  const channels = remaining.slice(0, channelsPerPage)
  const pages = await Promise.allSettled(channels.map((channel) => board.threads({ ...query, channel })))
  const live = await access.recheck()
  const nextChannelsFrom = remaining.slice(channelsPerPage).find(live.canRead) ?? null
  const searched: Coverage[] = []
  const failed: SearchResult['failed'] = []
  const found: ThreadSummaryView[] = []
  pages.forEach((page, index) => {
    const channel = channels[index]
    if (!live.canRead(channel)) return
    if (page.status === 'rejected') {
      failed.push({ channel, error: page.reason })
      return
    }
    const matches = page.value.threads.filter(({ message }) => message.channel === channel)
    found.push(...matches)
    searched.push({ channel, matches: matches.length, scanned: page.value.scanned ?? null, older: page.value.older ?? null })
  })

  const threads = found.sort(newestFirst).slice(0, MAX_RESULTS)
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
    complete: !partial && !nextChannelsFrom,
  }
}
