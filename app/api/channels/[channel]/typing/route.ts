import { channelParam, sameAsMissing, memberRoute } from '@/lib/api-route'
import { scopedBoard } from '@/lib/board/scope'
import { readableThread } from '@/lib/board/threads'
import { typingView } from '@/lib/board/typing'
import { channelAccess, readableChannel } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import { TYPING_LEASE_SECONDS, TYPING_THREAD_HEADER } from '@/lib/messages/typing'
import { getSessionMember } from '@/lib/session'

export const maxDuration = 60

export const POST = memberRoute<{ channel: string }>(async ({ request, member }, params) => {
  const thread = request.headers.get(TYPING_THREAD_HEADER)
  const site = request.headers.get('sec-fetch-site')
  if (!thread || (site && site !== 'same-origin')) return new Response(null, { status: 403 })
  const access = await channelAccess(pool, member.userId)
  const root = (await readableThread(thread, access, { limit: 1 }))?.message
  if (!root || root.channel !== params.channel) return new Response(null, { status: 404 })
  await scopedBoard(access, member.handle, true, root.channel).typing(root.id, undefined, { lease: TYPING_LEASE_SECONDS })
  return new Response(null, { status: 204 })
})

export const GET = memberRoute<{ channel: string }>(async ({ request, member }, params) => {
  const channel = channelParam(params.channel)
  const access = await channelAccess(pool, member.userId)
  if (!access.canRead(channel)) throw sameAsMissing('Canale non disponibile.')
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
            if (current?.userId !== member.userId || !(await readableChannel(pool, channel, member.userId))) break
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
