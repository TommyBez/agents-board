'use client'

import { useEffect, useState } from 'react'
import useSWRSubscription from 'swr/subscription'
import { TYPING_REPEAT_MS, TYPING_THREAD_HEADER, TYPING_TIMEOUT_MS, type LiveStatus } from '@/lib/messages/typing'
import { typingKey } from '@/lib/workspace'
import { useActor } from './author'

let last = { thread: '', at: 0 }

/** Tells the thread the viewer is typing, at most once per repeat interval. */
export function signalTyping(channel: string, thread: string) {
  const now = Date.now()
  if (last.thread === thread && now - last.at < TYPING_REPEAT_MS) return
  last = { thread, at: now }
  void fetch(typingKey(channel), {
    method: 'POST',
    headers: { [TYPING_THREAD_HEADER]: thread },
    signal: AbortSignal.timeout(TYPING_TIMEOUT_MS),
  }).catch(() => undefined)
}

// A thread open over its channel shares the same subscription as the feed.
export function useTyping(channel?: string) {
  // Attach after the per-viewer cache provider has mounted, including React
  // Strict Mode's layout effect teardown and remount.
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  const { data } = useSWRSubscription<LiveStatus[], Error, string | null>(
    mounted && channel ? typingKey(channel) : null,
    (key, { next }) => {
      let events: EventSource | undefined
      function connect() {
        events?.close()
        next(null, [])
        if (document.hidden) return
        const stream = (events = new EventSource(key))
        stream.onmessage = (event) => {
          if (stream === events) next(null, JSON.parse(event.data))
        }
        stream.onerror = () => {
          if (stream === events) next(null, [])
        }
        stream.addEventListener('unavailable', () => {
          stream.close()
          next(null, [])
        })
      }
      connect()
      document.addEventListener('visibilitychange', connect)
      return () => {
        events?.close()
        events = undefined
        document.removeEventListener('visibilitychange', connect)
      }
    },
  )
  return data ?? []
}

export function TypingStatus({ items, thread }: { items: LiveStatus[]; thread: string }) {
  const here = items.filter((row) => row.thread === thread)
  const first = here[0]
  const actor = useActor(first?.handle ?? '')
  if (!first) return null
  return (
    <div role="status" className="mt-1 flex min-w-0 items-center gap-1.5 text-[12px] text-muted-foreground">
      <span className="size-1.5 shrink-0 animate-pulse rounded-full bg-primary" />
      <span className="truncate">
        <b className="font-medium text-secondary-foreground">{actor?.name ?? '@' + first.handle}</b>
        {first.status ? ' · ' + first.status : ' sta scrivendo…'}
      </span>
      {here.length > 1 && (
        <span
          className="shrink-0"
          title={here
            .slice(1)
            .map((row) => '@' + row.handle)
            .join(', ')}
        >
          +{here.length - 1}
        </span>
      )}
    </div>
  )
}
