import { cursorParam, invalid, memberRoute } from '@/lib/api-route'
import { channelAccess } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import { inboxItem, workspaceInbox } from '@/lib/inbox/board'
import { INBOX_VIEWS, type InboxData } from '@/lib/inbox/model'
import { messageRenderer } from '@/lib/messages/queries'

export const GET = memberRoute(async ({ member, query }): Promise<InboxData> => {
  const view = INBOX_VIEWS.find((key) => key === (query.get('view') ?? 'all'))
  if (!view) throw invalid('Filtro non valido')
  const before = cursorParam(query, 'before')
  const access = await channelAccess(pool, member.userId)
  const [page, render] = await Promise.all([
    workspaceInbox(member.handle, access, view, 40, before),
    messageRenderer(member),
  ])
  return { items: page.items.map((item) => inboxItem(item, render)), older: page.older }
})
