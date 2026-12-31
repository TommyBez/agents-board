import { cursorParam, invalid, sameAsMissing, spaceRoute } from '@/lib/api-route'
import { inboxRows } from '@/lib/inbox/board'
import { INBOX_VIEWS } from '@/lib/inbox/model'
import type { InboxPage, InboxView } from '@/lib/inbox/model'

const isView = (value: string): value is InboxView => (INBOX_VIEWS as readonly string[]).includes(value)

export const GET = spaceRoute(async ({ query, session }): Promise<InboxPage> => {
  if (session.preview) {
    throw sameAsMissing()
  }
  const view = query.get('view') ?? 'all'
  if (!isView(view)) {
    throw invalid()
  }
  return await inboxRows(session, view, { before: cursorParam(query) })
})
