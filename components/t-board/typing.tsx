import { useEffect, useState } from 'react'
import { z } from 'zod/mini'

import { TYPING_REPEAT_MS, TYPING_THREAD_HEADER, TYPING_TIMEOUT_MS } from '@/lib/messages/typing'
import type { TypingActor } from '@/lib/messages/typing'

const typingActors: z.ZodMiniType<TypingActor[]> = z.array(
  z.object({
    handle: z.string(),
    name: z.string(),
    kind: z.enum(['human', 'agent', 'external-agent']),
    via: z.optional(z.string()),
    thread: z.string(),
    status: z.nullable(z.string()),
  })
)

const NOBODY: TypingActor[] = []

const typingUrl = (channel: string) => `/api/channels/${encodeURIComponent(channel)}/typing`

let last = { thread: '', at: 0 }

export const signalTyping = (channel: string, thread: string) => {
  const now = Date.now()
  if (last.thread === thread && now - last.at < TYPING_REPEAT_MS) {
    return
  }
  last = { thread, at: now }
  void fetch(typingUrl(channel), {
    method: 'POST',
    headers: { [TYPING_THREAD_HEADER]: thread },
    signal: AbortSignal.timeout(TYPING_TIMEOUT_MS),
  }).catch(() => null)
}

export const useTyping = (channel: string) => {
  const [typing, setTyping] = useState(NOBODY)
  useEffect(() => {
    let source: EventSource | undefined
    const connect = () => {
      source?.close()
      if (document.visibilityState === 'hidden') {
        setTyping(NOBODY)
        return
      }
      source = new EventSource(typingUrl(channel))
      source.addEventListener('message', (event: MessageEvent<string>) => {
        setTyping(typingActors.parse(JSON.parse(event.data)))
      })
      source.addEventListener('error', () => {
        setTyping(NOBODY)
      })
    }
    connect()
    document.addEventListener('visibilitychange', connect)
    return () => {
      source?.close()
      document.removeEventListener('visibilitychange', connect)
    }
  }, [channel])
  return typing
}

const activity = ({ kind, status }: TypingActor) => {
  if (status !== null) {
    return ` · ${status}`
  }
  return kind === 'agent' ? ' sta lavorando…' : ' sta scrivendo…'
}

export const TypingStatus = ({ items, thread }: { items: TypingActor[]; thread: string }) => {
  const others = items.filter((row) => row.thread === thread)
  const first = others.shift()
  return (
    first && (
      <output className="text-muted-foreground mt-1 flex min-w-0 items-center gap-1.5 text-[12px]">
        <span className="bg-primary size-1.5 shrink-0 animate-pulse rounded-full" />
        <span className="truncate">
          <b className="text-secondary-foreground font-medium">{first.name}</b>
          {activity(first)}
        </span>
        {others.length > 0 && (
          <span className="shrink-0" title={others.map((row) => `@${row.handle}`).join(', ')}>
            +{others.length}
          </span>
        )}
      </output>
    )
  )
}
