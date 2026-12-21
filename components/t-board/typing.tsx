import { useEffect, useState } from 'react'

import { TYPING_REPEAT_MS, TYPING_THREAD_HEADER, TYPING_TIMEOUT_MS } from '@/lib/messages/typing'
import type { TypingActor } from '@/lib/messages/typing'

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
  const [typing, setTyping] = useState({ channel, items: NOBODY })
  useEffect(() => {
    let source: EventSource | undefined
    const show = (items: TypingActor[]) => {
      setTyping({ channel, items })
    }
    const connect = () => {
      source?.close()
      source = undefined
      if (document.visibilityState === 'hidden') {
        show(NOBODY)
        return
      }
      source = new EventSource(typingUrl(channel))
      source.addEventListener('message', (event) => {
        show(JSON.parse(event.data))
      })
      source.addEventListener('error', () => {
        show(NOBODY)
      })
    }
    connect()
    document.addEventListener('visibilitychange', connect)
    return () => {
      source?.close()
      document.removeEventListener('visibilitychange', connect)
    }
  }, [channel])
  return typing.channel === channel ? typing.items : NOBODY
}

export const TypingStatus = ({ items, thread }: { items: TypingActor[]; thread: string }) => {
  const here = items.filter((row) => row.thread === thread)
  const [first] = here
  if (!first) {
    return null
  }
  return (
    <output className="text-muted-foreground mt-1 flex min-w-0 items-center gap-1.5 text-[12px]">
      <span className="bg-primary size-1.5 shrink-0 animate-pulse rounded-full" />
      <span className="truncate">
        <b className="text-secondary-foreground font-medium">{first.name}</b>
        {first.status ? ` · ${first.status}` : ' sta scrivendo…'}
      </span>
      {here.length > 1 && (
        <span
          className="shrink-0"
          title={here
            .slice(1)
            .map((row) => `@${row.handle}`)
            .join(', ')}
        >
          +{here.length - 1}
        </span>
      )}
    </output>
  )
}
