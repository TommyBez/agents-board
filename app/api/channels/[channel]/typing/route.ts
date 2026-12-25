import type { TypingActor } from '@/components/t-board/typing'
import { admit, workspaceRoute } from '@/lib/api-route'
import { scopedBoard } from '@/lib/board/scope'
import { rootContaining } from '@/lib/board/threads'
import { typingView } from '@/lib/board/typing'
import { TYPING_LEASE_SECONDS, TYPING_THREAD_HEADER } from '@/lib/messages/typing'
import { knownAuthors } from '@/lib/people'
import { getSessionMember } from '@/lib/session'

export const maxDuration = 60

export const POST = workspaceRoute<{ channel: string }>(async ({ request, member, access }, { channel }) => {
  admit(access.canRead(channel), 404)
  const thread = request.headers.get(TYPING_THREAD_HEADER) ?? ''
  admit(thread !== '', 400)
  const root = await rootContaining(thread, access)
  admit(root?.channel === channel, 404)
  await scopedBoard(access, member.handle, true, root.channel).typing(root.id, undefined, { lease: TYPING_LEASE_SECONDS })
  return new Response(null, { status: 204 })
})

export const GET = workspaceRoute<{ channel: string }>(({ request, member, access }, { channel }) => {
  admit(access.canRead(channel), 404)
  const board = scopedBoard(access, member.handle, false, channel)

  const stop = new AbortController()
  const signal = AbortSignal.any([request.signal, stop.signal, AbortSignal.timeout(50_000)])
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const encoder = new TextEncoder()
      try {
        const { authorNamed } = await knownAuthors(member)
        for await (const items of board.listTyping({ channel }, { signal })) {
          if (signal.aborted) {
            break
          }
          const rows = typingView(items, channel).filter((row) => row.handle !== member.handle)
          if (rows.length) {
            const current = await getSessionMember()
            const currentAccess = current?.userId === member.userId ? await access.recheck() : null
            if (currentAccess?.canRead(channel) !== true) {
              break
            }
          }
          if (signal.aborted) {
            break
          }
          const typing: TypingActor[] = rows.map(({ handle, ...row }) => ({ ...authorNamed(handle), ...row }))
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(typing)}\n\n`))
        }
      } finally {
        if (!stop.signal.aborted) {
          controller.close()
        }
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
