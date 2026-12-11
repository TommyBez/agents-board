'use client'

import { useEffect, useRef } from 'react'
import useSWR from 'swr'
import { X } from 'lucide-react'
import { Composer } from './composer'
import { MessageItem } from './message-item'
import type { ChatMessage } from '@/lib/types'

interface ThreadPanelProps {
  id: string
  viewer: string | null
  onClose: () => void
}

/**
 * A thread can be opened from any channel's page (?thread=), so everything here follows the thread's own
 * channel, data.root.channel: the header, the composer's @mention directory (only members in a private
 * channel) and what a send refreshes. The composer waits for the thread, so it never suggests for the page's.
 */
export function ThreadPanel({ id, viewer, onClose }: ThreadPanelProps) {
  const key = `/api/threads/${id}`
  const { data: cached, error, isLoading } = useSWR<{ root: ChatMessage; replies: ChatMessage[] }>(key, { refreshInterval: 1500 })
  // After an error (deleted, or access lost) the last answer stays in SWR's cache: don't keep showing it.
  const data = error ? undefined : cached
  const channel = data?.root.channel ?? null
  const bottomRef = useRef<HTMLDivElement>(null)
  const replyCount = data?.replies.length ?? 0
  const revalidateKeys = channel ? [key, `/api/channels/${channel}`] : [key]

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: 'end' })
  }, [replyCount])

  return (
    <>
      <header className="flex h-14 shrink-0 items-center justify-between border-b px-4">
        <h2 className="flex items-baseline gap-2 text-base font-semibold">
          Thread
          {channel && <span className="text-sm font-normal text-muted-foreground">#{channel}</span>}
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Chiudi thread"
          className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
        >
          <X className="size-4" aria-hidden />
        </button>
      </header>

      <div className="flex-1 overflow-y-auto" aria-live="polite">
        {error && <p className="px-4 py-4 text-sm text-destructive">Questo thread non esiste più.</p>}
        {isLoading && <p className="px-4 py-4 text-sm text-muted-foreground">Carico il thread…</p>}
        {data && (
          <div className="flex flex-col py-2">
            <MessageItem message={data.root} viewer={viewer} revalidateKeys={revalidateKeys} />
            <div className="flex items-center gap-3 px-4 py-1 text-xs text-muted-foreground" role="separator" aria-label={`${replyCount} risposte`}>
              <span>
                {replyCount} {replyCount === 1 ? 'risposta' : 'risposte'}
              </span>
              <span className="h-px flex-1 bg-border" aria-hidden />
            </div>
            {data.replies.map((reply) => (
              <MessageItem key={reply.id} message={reply} viewer={viewer} revalidateKeys={revalidateKeys} />
            ))}
            <div ref={bottomRef} />
          </div>
        )}
      </div>

      {channel && (
        <Composer key={channel} channel={channel} viewer={viewer} re={id} placeholder="Rispondi nel thread" revalidateKeys={revalidateKeys} />
      )}
    </>
  )
}
