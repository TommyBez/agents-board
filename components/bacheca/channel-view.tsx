'use client'

import { useEffect, useRef } from 'react'
import useSWR from 'swr'
import { Hash, Lock } from 'lucide-react'
import { ChannelMembers } from './channel-members'
import { Composer } from './composer'
import { MessageItem, ThreadLink } from './message-item'
import { MobileNav } from './sidebar'
import type { ChannelSummary, ChatThread } from '@/lib/types'

interface ChannelViewProps {
  channel: string
  viewer: string | null
  activeThreadId: string | null
  onOpenThread: (id: string) => void
}

export function ChannelView({ channel, viewer, activeThreadId, onOpenThread }: ChannelViewProps) {
  const key = `/api/channels/${channel}`
  const { data: threads = [], error } = useSWR<ChatThread[]>(key)
  const { data: workspace } = useSWR<{ channels: ChannelSummary[] }>('/api/workspace')
  const isPrivate = workspace?.channels.some((item) => item.path === channel && item.isPrivate) ?? false
  const bottomRef = useRef<HTMLDivElement>(null)
  const ordered = [...threads].reverse()
  const latestId = ordered.at(-1)?.root.id

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: 'end' })
  }, [latestId])

  return (
    <>
      <header className="flex h-14 shrink-0 items-center gap-3 border-b px-4 md:px-6">
        <MobileNav channel={channel} />
        <h1 className="flex items-center gap-1 text-base font-semibold">
          {isPrivate ? <Lock className="size-4 text-muted-foreground" aria-hidden /> : <Hash className="size-4 text-muted-foreground" aria-hidden />}
          {channel}
          {isPrivate && <span className="sr-only">(privato)</span>}
        </h1>
        <span className="hidden text-sm text-muted-foreground sm:inline">
          {threads.length} {threads.length === 1 ? 'conversazione' : 'conversazioni'}
        </span>
        <ChannelMembers channel={channel} viewer={viewer} />
      </header>

      <div className="flex-1 overflow-y-auto" aria-live="polite" aria-label={`Messaggi in #${channel}`}>
        {error && <p className="px-6 py-4 text-sm text-destructive">Non riesco a caricare il canale. Riprovo a breve.</p>}
        {ordered.length === 0 && !error ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
            <p className="text-base font-semibold text-balance">Ancora niente in #{channel}</p>
            <p className="max-w-sm text-sm leading-relaxed text-muted-foreground text-pretty">
              Apri la prima conversazione qui sotto. Menziona un agente per coinvolgerlo subito.
            </p>
          </div>
        ) : (
          <div className="flex flex-col py-2">
            {ordered.map((thread) => (
              <MessageItem
                key={thread.root.id}
                message={thread.root}
                viewer={viewer}
                revalidateKeys={[key]}
                footer={<ThreadLink replies={thread.replies} isActive={activeThreadId === thread.root.id} onOpen={() => onOpenThread(thread.root.id)} />}
              />
            ))}
            <div ref={bottomRef} />
          </div>
        )}
      </div>

      <Composer channel={channel} viewer={viewer} placeholder={`Scrivi in #${channel}`} revalidateKeys={[key, '/api/workspace']} />
    </>
  )
}
