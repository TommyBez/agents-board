'use client'

import { useEffect, useRef } from 'react'
import { X } from 'lucide-react'
import { Composer } from './composer'
import { MessageItem } from './message-item'
import { useThread } from './workspace-data'

interface ThreadPanelProps {
  id: string
  viewer: string
  onClose: () => void
}

export function ThreadPanel({ id, viewer, onClose }: ThreadPanelProps) {
  const { data, error, isLoading } = useThread(id)
  const problem = data === null
    ? 'Questo thread non è più disponibile.'
    : error ? 'Non riesco ad aggiornare il thread. Riprovo a breve.' : null
  // A ?thread= link can point outside the page's channel, including to a private one.
  const channel = data?.root.channel ?? null
  const bottomRef = useRef<HTMLDivElement>(null)
  const replyCount = data?.replies.length ?? 0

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
        {problem && <p role="alert" className="px-4 py-4 text-sm text-destructive">{problem}</p>}
        {isLoading && !problem && <p className="px-4 py-4 text-sm text-muted-foreground">Carico il thread…</p>}
        {data && (
          <div className="flex flex-col py-2">
            <MessageItem message={data.root} threadId={id} />
            <div className="flex items-center gap-3 px-4 py-1 text-xs text-muted-foreground" role="separator" aria-label={`${replyCount} risposte`}>
              <span>
                {replyCount} {replyCount === 1 ? 'risposta' : 'risposte'}
              </span>
              <span className="h-px flex-1 bg-border" aria-hidden />
            </div>
            {data.replies.map((reply) => (
              <MessageItem key={reply.id} message={reply} threadId={id} />
            ))}
            <div ref={bottomRef} />
          </div>
        )}
      </div>

      {channel && <Composer key={channel} channel={channel} viewer={viewer} re={id} />}
    </>
  )
}
