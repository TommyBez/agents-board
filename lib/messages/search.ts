import 'server-only'
import type { Board, ThreadSummaryView } from '@vercel/board'

import { asBoardError } from '@/lib/board/errors'
import { MIN_SEARCH_TEXT } from '@/lib/board/limits'
import { listChannels } from '@/lib/channels/directory'
import type { ChannelAccess } from '@/lib/channels/visibility'
import type { Page } from '@/lib/types'

export interface SearchPage extends Page<{ id: string; channel: string; text: string; author: string; replies: number; at: string }> {
  channelRequired?: boolean
  partial?: boolean
}

export const validSearchScope = (input: { channel?: string; before?: string; channelsFrom?: string; text?: string }): boolean =>
  input.channelsFrom === undefined
    ? input.before === undefined || input.channel !== undefined || input.text === undefined || input.text.length >= MIN_SEARCH_TEXT
    : input.channel === undefined && input.before === undefined

export const newestFirst = (a: ThreadSummaryView, b: ThreadSummaryView) =>
  (b.last ?? b.message).createdAt.localeCompare((a.last ?? a.message).createdAt)

type ThreadQuery = ({ mentions: string } | { text: string }) & {
  channel?: string
  before?: string
  channelsFrom?: string
  limit: number
}

const MAX_RESULTS = 100

const searchByChannel = async (board: Board, access: ChannelAccess, { channelsFrom, ...query }: ThreadQuery, channelsPerPage: number) => {
  const listed = await listChannels(access)
  const remaining = listed.map(({ path }) => path).filter((path) => channelsFrom === undefined || path.localeCompare(channelsFrom) >= 0)
  const pages = await Promise.all(
    remaining.slice(0, channelsPerPage).map(async (channel) => {
      try {
        const { threads, scanned, older } = await board.threads({ ...query, channel })
        return { channel, threads: threads.filter(({ message }) => message.channel === channel), scanned, older }
      } catch (error) {
        return { channel, error }
      }
    })
  )
  const live = await access.recheck()
  const nextChannelsFrom = remaining.slice(channelsPerPage).find(live.canRead) ?? null
  const readable = pages.filter(({ channel }) => live.canRead(channel))
  const failed = readable.flatMap(({ channel, threads, error }) => (threads ? [] : { channel, error }))
  const searched = readable.flatMap(({ channel, threads, scanned = null, older = null }) =>
    threads ? { channel, matches: threads.length, scanned, older } : []
  )
  const found = readable.flatMap(({ threads }) => threads ?? []).toSorted(newestFirst)
  const threads = found.slice(0, MAX_RESULTS)
  const moreMatches = found.length - threads.length
  const partial = failed.length > 0 || moreMatches > 0 || searched.some(({ older, scanned }) => older !== null || scanned !== null)
  const complete = !partial && nextChannelsFrom === null
  return { threads, older: null, scanned: undefined, searched, failed, moreMatches, nextChannelsFrom, partial, complete }
}

export const searchThreads = async (board: Board, access: ChannelAccess, input: ThreadQuery, channelsPerPage = 20) => {
  const { channelsFrom, ...query } = input
  if (query.channel !== undefined || (channelsFrom === undefined && ('mentions' in query || query.text.length >= MIN_SEARCH_TEXT))) {
    try {
      const { threads: found, scanned, older = null } = await board.threads(query)
      const live = await access.recheck()
      const threads = found.filter(({ message }) => live.canRead(message.channel)).toSorted(newestFirst)
      const searched = [{ channel: query.channel ?? '*', matches: threads.length, scanned: scanned ?? null, older }]
      const partial = scanned !== undefined
      const complete = !partial && older === null
      return { threads, older, scanned, searched, failed: [], moreMatches: 0, nextChannelsFrom: null, partial, complete }
    } catch (error) {
      if (query.channel !== undefined || query.before !== undefined || asBoardError(error)?.code !== 'not_supported') {
        throw error
      }
    }
  }

  return await searchByChannel(board, access, input, channelsPerPage)
}
