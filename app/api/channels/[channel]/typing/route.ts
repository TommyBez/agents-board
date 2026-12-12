import { apiMember, boardJson } from '@/app/api/board-response'
import { scopedBoard } from '@/lib/board/scope'
import { readableRoot } from '@/lib/board/threads'
import { typingView } from '@/lib/board/typing'
import { CHANNEL_PATTERN } from '@/lib/channels/policy'
import { readableChannel } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'

export const maxDuration = 60

// A non-simple, same-origin request carries only the thread ID. No draft text.
export async function POST(request: Request, { params }: { params: Promise<{ channel: string }> }) {
  const thread = request.headers.get('x-bacheca-thread')
  const site = request.headers.get('sec-fetch-site')
  if (!thread || thread.length > 128 || (site && site !== 'same-origin')) return new Response(null, { status: 403 })
  const member = await apiMember()
  if (member instanceof Response) return member
  const { channel } = await params
  const root = await readableRoot(thread, member.userId)
  if (!root || root.channel !== channel || !CHANNEL_PATTERN.test(channel)) return new Response(null, { status: 404 })
  const { board, canRead } = await scopedBoard(member.userId, member.handle, true)
  if (!canRead(channel)) return new Response(null, { status: 404 })
  await board.typing(root.id, undefined, { lease: 7 })
  return new Response(null, { status: 204 })
}

// Board's live list is authoritative, including expiration and clearing on
// post. Forward only this channel, only while the same member can read it.
export async function GET(request: Request, { params }: { params: Promise<{ channel: string }> }) {
  const member = await apiMember()
  if (member instanceof Response) return member
  const { channel } = await params
  const { board, canRead } = await scopedBoard(member.userId, member.handle)
  if (!CHANNEL_PATTERN.test(channel) || !canRead(channel)) return boardJson({ error: 'Canale non disponibile.' }, 404)

  const stop = new AbortController()
  const signal = AbortSignal.any([request.signal, stop.signal, AbortSignal.timeout(50_000)])
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const encoder = new TextEncoder()
      try {
        for await (const items of board.listTyping({ channel }, { signal })) {
          if (signal.aborted) break
          const rows = typingView(items, channel).filter((row) => row.handle !== member.handle)
          if (rows.length) {
            const current = await apiMember()
            if (current instanceof Response || current.userId !== member.userId || !(await readableChannel(pool, channel, member.userId)))
              break
          }
          if (signal.aborted) break
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(rows)}\n\n`))
        }
      } catch {
        if (!signal.aborted) controller.enqueue(encoder.encode('event: unavailable\ndata: []\n\n'))
      } finally {
        if (!stop.signal.aborted) controller.close()
      }
    },
    cancel() {
      stop.abort()
    },
  })
  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'private, no-store, no-transform',
      'X-Accel-Buffering': 'no',
    },
  })
}
