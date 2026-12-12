import { apiMember, boardJson } from '@/app/api/board-response'
import { scopedBoard } from '@/lib/board/scope'
import { inboxItem, inboxPage } from '@/lib/inbox/board'
import { INBOX_VIEWS } from '@/lib/inbox/model'
import { messageRenderer } from '@/lib/messages/queries'

export async function GET(request: Request) {
  const member = await apiMember()
  if (member instanceof Response) return member
  const params = new URL(request.url).searchParams
  const view = INBOX_VIEWS.find((key) => key === (params.get('view') ?? 'all'))
  const before = params.get('before') ?? undefined
  if (!view || (before && before.length > 512)) return boardJson({ error: 'Filtro non valido' }, 400)
  const { board } = await scopedBoard(member.userId, member.handle)
  const [page, render] = await Promise.all([inboxPage(board, member.userId, view, 40, before), messageRenderer(member.handle)])
  return boardJson({ items: page.items.map((item) => inboxItem(item, render)), older: page.older })
}
