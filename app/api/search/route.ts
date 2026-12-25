import type { SearchPage } from '@/components/t-board/search'
import { cursorParam, invalid, sameAsMissing, unavailable, workspaceRoute } from '@/lib/api-route'
import { needsChannel } from '@/lib/board/errors'
import { MAX_SEARCH_TEXT, MIN_SEARCH_TEXT } from '@/lib/board/limits'
import { scopedBoard } from '@/lib/board/scope'
import { threadSummary } from '@/lib/messages/queries'
import { searchThreads } from '@/lib/messages/search'

const FROM_CHANNEL = 'channel:'

const position = (cursor?: string) =>
  cursor?.startsWith(FROM_CHANNEL) === true ? { channelsFrom: cursor.slice(FROM_CHANNEL.length) } : { before: cursor }

export const GET = workspaceRoute(async ({ member, query, access }): Promise<SearchPage> => {
  const text = query.get('q')?.trim() ?? ''
  const scope = query.get('channel') ?? ''
  const channel = scope === '' ? undefined : scope
  if (text.length < MIN_SEARCH_TEXT || text.length > MAX_SEARCH_TEXT) {
    throw invalid()
  }
  if (channel !== undefined && !access.canRead(channel)) {
    throw sameAsMissing()
  }
  try {
    const page = await searchThreads(
      scopedBoard(access, member.handle, false, channel),
      access,
      { text, channel, ...position(cursorParam(query)), limit: 25 },
      8
    )
    if (page.failed.length && !page.searched.length) {
      throw unavailable()
    }
    return {
      items: page.threads.map((item) => threadSummary(item, text)),
      next: page.older ?? (page.nextChannelsFrom === null ? null : FROM_CHANNEL + page.nextChannelsFrom),
      partial: page.partial,
    }
  } catch (error) {
    if (needsChannel(error)) {
      return { items: [], next: null, channelRequired: true }
    }
    throw error
  }
})
