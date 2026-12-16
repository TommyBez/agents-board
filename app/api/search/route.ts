import { channelParam, cursorParam, sameAsMissing, invalid, json, memberRoute } from '@/lib/api-route'
import { needsChannel } from '@/lib/board/errors'
import { scopedBoard } from '@/lib/board/scope'
import { MAX_SEARCH_TEXT, MIN_SEARCH_TEXT } from '@/lib/board/limits'
import { searchThreads, validSearchScope } from '@/lib/messages/search'
import { channelAccess } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import { threadSummary } from '@/lib/messages/queries'
import type { SearchPage } from '@/lib/workspace'

export const GET = memberRoute(async ({ member, query }): Promise<SearchPage | Response> => {
  const text = query.get('q')?.trim()
  const channel = query.get('channel') || undefined
  const before = cursorParam(query, 'before')
  const channelsFrom = query.get('channelsFrom') || undefined
  if (!text || text.length < MIN_SEARCH_TEXT || text.length > MAX_SEARCH_TEXT || !validSearchScope({ channel, before, channelsFrom, text })) {
    throw invalid('Ricerca non valida')
  }
  if (channel) channelParam(channel, 'Ricerca non valida')
  if (channelsFrom) channelParam(channelsFrom, 'Ricerca non valida')
  const access = await channelAccess(pool, member.userId)
  if (channel && !access.canRead(channel)) throw sameAsMissing('Canale non disponibile')
  try {
    const page = await searchThreads(
      scopedBoard(access, member.handle, false, channel),
      access,
      { text, channel, before, channelsFrom, limit: 25 },
      8,
    )
    if (page.failed.length && !page.searched.length) return json({ error: 'Ricerca non disponibile' }, 503)
    return {
      items: page.threads.map((item) => threadSummary(item, text)),
      older: page.older,
      nextChannelsFrom: page.nextChannelsFrom,
      partial: page.partial,
    }
  } catch (error) {
    if (needsChannel(error)) return { items: [], older: null, channelRequired: true }
    throw error
  }
})
