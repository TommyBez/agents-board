import { channelIn, invalid, sameAsMissing, spaceRoute } from '@/lib/api-route'
import { namedAuthors } from '@/lib/board/actors'
import { scopedBoard } from '@/lib/board/scope'
import { rootContaining } from '@/lib/board/threads'
import { typingView } from '@/lib/board/typing'
import { listExternalAgentIdentities } from '@/lib/external-agents'
import { TYPING_LEASE_SECONDS, TYPING_THREAD_HEADER } from '@/lib/messages/typing'
import type { TypingActor } from '@/lib/messages/typing'
import { getSessionMember } from '@/lib/session'
import { participants } from '@/lib/spaces/directory'

export const maxDuration = 60

interface TypingParams {
  space: string
  channel: string
}

export const POST = spaceRoute<TypingParams>(async ({ request, session }, { channel }) => {
  const { path } = channelIn(session, channel)
  const thread = request.headers.get(TYPING_THREAD_HEADER) ?? ''
  if (!thread) {
    throw invalid()
  }
  const root = await rootContaining(thread, session.access)
  if (root?.channel !== path) {
    throw sameAsMissing()
  }
  await scopedBoard(session.access, session.member.handle, true, root.channel).typing(root.id, undefined, { lease: TYPING_LEASE_SECONDS })
  return new Response(null, { status: 204 })
})

export const GET = spaceRoute<TypingParams>(({ request, session }, { channel }) => {
  const { member, space, access, agents } = session
  const { path } = channelIn(session, channel)
  const board = scopedBoard(access, member.handle, false, path)

  const stop = new AbortController()
  const signal = AbortSignal.any([request.signal, stop.signal, AbortSignal.timeout(50_000)])
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const encoder = new TextEncoder()
      try {
        const [actors, identities] = await Promise.all([participants(space, { agents }), listExternalAgentIdentities(space.id)])
        const named = namedAuthors(actors, identities)
        for await (const items of board.listTyping({ channel: path }, { signal })) {
          if (signal.aborted) {
            break
          }
          const rows = typingView(items, path).filter((row) => row.handle !== member.handle)
          if (rows.length) {
            const current = await getSessionMember()
            if (current?.userId !== member.userId) {
              break
            }
            const currentAccess = await access.recheck()
            if (!currentAccess.canRead(path)) {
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
  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'private, no-store, no-transform',
      'X-Accel-Buffering': 'no',
    },
  })
})
