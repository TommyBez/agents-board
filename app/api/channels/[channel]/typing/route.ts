import { channelRoute, invalid, sameAsMissing } from '@/lib/api-route'
import { scopedBoard } from '@/lib/board/scope'
import { rootContaining } from '@/lib/board/threads'
import { typingView } from '@/lib/board/typing'
import { TYPING_LEASE_SECONDS, TYPING_THREAD_HEADER } from '@/lib/messages/typing'
import { getSessionMember } from '@/lib/session'

export const maxDuration = 60

export const POST = channelRoute(async (channel, { request, member, access }) => {
  const thread = request.headers.get(TYPING_THREAD_HEADER)
  if (!thread) throw invalid()
  const root = await rootContaining(thread, access)
  if (root?.channel !== channel) throw sameAsMissing()
  await scopedBoard(access, member.handle, true, root.channel).typing(root.id, undefined, { lease: TYPING_LEASE_SECONDS })
  return new Response(null, { status: 204 })
})

export const GET = channelRoute(async (channel, { request, member, access }) => {
  const board = scopedBoard(access, member.handle, false, channel)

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
            const current = await getSessionMember()
            if (current?.userId !== member.userId || !(await access.recheck()).canRead(channel)) break
          }
          if (signal.aborted) break
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(rows)}\n\n`))
        }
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
})
