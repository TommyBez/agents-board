import { apiMember, boardJson } from '@/app/api/board-response'
import { asBoardError } from '@/lib/board/errors'
import { scopedBoard } from '@/lib/board/scope'
import { searchThreads } from '@/lib/board/search'
import { CHANNEL_PATTERN } from '@/lib/channels/policy'
import { threadSummary } from '@/lib/messages/queries'

export async function GET(request: Request) {
  const member = await apiMember()
  if (member instanceof Response) return member
  const params = new URL(request.url).searchParams
  const text = params.get('q')?.trim()
  const channel = params.get('channel') || undefined
  const before = params.get('before') || undefined
  const channelsFrom = params.get('channelsFrom') || undefined
  if (channelsFrom && (channel || before || !CHANNEL_PATTERN.test(channelsFrom))) return boardJson({ error: 'Ricerca non valida' }, 400)
  if (!text || text.length < 3 || text.length > 200 || (channel && !CHANNEL_PATTERN.test(channel)) || (before && before.length > 2048)) {
    return boardJson({ error: 'Ricerca non valida' }, 400)
  }
  const { board, canRead } = await scopedBoard(member.userId, member.handle)
  if (channel && !canRead(channel)) return boardJson({ error: 'Canale non disponibile' }, 404)
  try {
    const page = await searchThreads(board, member.userId, { text, channel, before, channelsFrom, limit: 25 }, 8)
    if (page.failed.length && !page.searched.length) return boardJson({ error: 'Ricerca non disponibile' }, 503)
    return boardJson({
      items: page.threads.map((item) => threadSummary(item, text)),
      older: page.older,
      nextChannelsFrom: page.nextChannelsFrom,
      partial:
        page.failed.length > 0 ||
        page.moreMatches > 0 ||
        page.searched.some((entry) => entry.scanned !== null || (entry.older !== null && entry.channel !== '*' && !channel)),
    })
  } catch (error) {
    if (asBoardError(error)?.code === 'not_supported') return boardJson({ items: [], older: null, channelRequired: true })
    throw error
  }
}
