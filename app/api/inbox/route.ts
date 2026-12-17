import { cursorParam, invalid, workspaceRoute } from '@/lib/api-route'
import { inboxItem, workspaceInbox } from '@/lib/inbox/board'
import { INBOX_VIEWS, type InboxRow } from '@/lib/inbox/model'
import { messageRenderer } from '@/lib/messages/queries'
import type { Page } from '@/lib/workspace'

export const GET = workspaceRoute(async ({ member, query, access }): Promise<Page<InboxRow>> => {
  const view = INBOX_VIEWS.find((key) => key === (query.get('view') ?? 'all'))
  if (!view) throw invalid()
  const [page, render] = await Promise.all([
    workspaceInbox(member.handle, access, view, 40, cursorParam(query)),
    messageRenderer(member),
  ])
  return { items: page.items.map((item) => inboxItem(item, render)), next: page.older }
})
