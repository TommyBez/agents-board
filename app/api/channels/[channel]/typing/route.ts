import { channelRoute, invalid, sameAsMissing } from '@/lib/api-route'
import { namedAuthors } from '@/lib/board/actors'
import { scopedBoard } from '@/lib/board/scope'
import { rootContaining } from '@/lib/board/threads'
import { typingView } from '@/lib/board/typing'
import { TYPING_LEASE_SECONDS, TYPING_THREAD_HEADER } from '@/lib/messages/typing'
import type { TypingActor } from '@/lib/messages/typing'
import { internalAgents, listActors } from '@/lib/people'
import { getSessionMember } from '@/lib/session'

export const maxDuration = 60

export const POST = channelRoute(async (channel, { request, member, access }) => {
  const thread = request.headers.get(TYPING_THREAD_HEADER)
  if (!thread) {
    throw invalid()
  }
  const root = await rootContaining(thread, access)
  if (root?.channel !== channel) {
    throw sameAsMissing()
  }
  await scopedBoard(access, member.handle, true, root.channel).typing(root.id, undefined, { lease: TYPING_LEASE_SECONDS })
  return new Response(null, { status: 204 })
})

export const GET = channelRoute((channel, { request, member, access }) => {
  const board = scopedBoard(access, member.handle, false, channel)

  const stop = new AbortController()
  const signal = AbortSignal.any([request.signal, stop.signal, AbortSignal.timeout(50_000)])
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const encoder = new TextEncoder()
      try {
        const [actors, identities] = await Promise.all([listActors(member), internalAgents()])
        const named = namedAuthors(actors, identities)
        for await (const items of board.listTyping({ channel }, { signal })) {
          if (signal.aborted) {
            break
          }
          const rows = typingView(items, channel).filter((row) => row.handle !== member.handle)
          if (rows.length) {
            const current = await getSessionMember()
            if (current?.userId !== member.userId) {
              break
            }
            const currentAccess = await access.recheck()
            if (!currentAccess.canRead(channel)) {
              break
            }
          }
          if (signal.aborted) {
            break
          }
          const typing: TypingActor[] = rows.map(({ handle, ...row }) => ({ ...named(handle), ...row }))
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
  return Promise.resolve(
    new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'private, no-store, no-transform',
        'X-Accel-Buffering': 'no',
      },
    })
  )
})
