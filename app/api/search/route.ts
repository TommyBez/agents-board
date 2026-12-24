import { channelIn, cursorParam, invalid, unavailable, workspaceRoute } from '@/lib/api-route'
import { MAX_SEARCH_TEXT, MIN_SEARCH_TEXT } from '@/lib/board/limits'
import { searchMessages } from '@/lib/messages/queries'
import type { SearchPage } from '@/lib/messages/search'

export const GET = workspaceRoute(async ({ query, session }): Promise<SearchPage> => {
  const text = query.get('q')?.trim() ?? ''
  const scope = query.get('channel') ?? ''
  if (text.length < MIN_SEARCH_TEXT || text.length > MAX_SEARCH_TEXT) {
    throw invalid()
  }
  const channel = scope === '' ? undefined : channelIn(session, scope)
  const page = await searchMessages(session, { text, channel, after: cursorParam(query) })
  if (!page) {
    throw unavailable()
  }
  return page
})
