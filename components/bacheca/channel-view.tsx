'use client'

import { useEffect, useRef } from 'react'
import useSWR from 'swr'
import { Hash, Lock } from 'lucide-react'
import { ArchiveChannelButton } from './archive-channel-button'
import { ChannelMembers } from './channel-members'
import { Composer } from './composer'
import { MessageItem, ThreadLink } from './message-item'
import { MobileNav } from './sidebar'
import { TaskBoard, tasksKey } from './task-board'
import { parseAsStringLiteral, useQueryState } from 'nuqs'
import { cn } from '@/lib/utils'
import type { ChannelSummary, ChatTask, ChatThread } from '@/lib/types'

const VIEWS = [
  { value: 'messaggi', label: 'Messaggi' },
  { value: 'task', label: 'Task' },
] as const

interface ChannelViewProps {
  channel: string
  viewer: string | null
  isAdmin: boolean
  activeThreadId: string | null
  onOpenThread: (id: string) => void
}

export function ChannelView({ channel, viewer, isAdmin, activeThreadId, onOpenThread }: ChannelViewProps) {
  const key = `/api/channels/${channel}`
  const { data: threads = [], error } = useSWR<ChatThread[]>(key)
  const { data: workspace } = useSWR<{ channels: ChannelSummary[] }>('/api/workspace')
  const isPrivate = workspace?.channels.some((item) => item.path === channel && item.isPrivate) ?? false
  const [view, setView] = useQueryState('vista', parseAsStringLiteral(['messaggi', 'task'] as const).withDefault('messaggi'))
  const { data: tasks = [] } = useSWR<ChatTask[]>(tasksKey(channel))
  const openTaskCount = tasks.filter((task) => task.state !== 'completed' && task.state !== 'failed' && task.state !== 'canceled').length
  const bottomRef = useRef<HTMLDivElement>(null)
  const ordered = [...threads].reverse()
  const latestId = ordered.at(-1)?.root.id

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: 'end' })
  }, [latestId])

  return (
    <>
      <header className="flex h-14 shrink-0 items-center gap-3 border-b px-4 md:px-6">
        <MobileNav channel={channel} viewer={viewer} isAdmin={isAdmin} />
        <h1 className="flex items-center gap-1 text-base font-semibold">
          {isPrivate ? <Lock className="size-4 text-muted-foreground" aria-hidden /> : <Hash className="size-4 text-muted-foreground" aria-hidden />}
          {channel}
          {isPrivate && <span className="sr-only">(privato)</span>}
        </h1>
        <span className="hidden text-sm text-muted-foreground sm:inline">
          {threads.length} {threads.length === 1 ? 'conversazione' : 'conversazioni'}
        </span>
        <div className="ml-auto flex items-center gap-1">
          <ChannelMembers channel={channel} viewer={viewer} />
          {isAdmin && <ArchiveChannelButton channel={channel} />}
        </div>
      </header>

      <div role="tablist" aria-label="Vista del canale" className="flex shrink-0 gap-1 border-b px-4 md:px-6">
        {VIEWS.map((item) => (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={view === item.value}
            onClick={() => setView(item.value === 'messaggi' ? null : item.value)}
            className={cn(
              '-mb-px flex h-10 items-center gap-1.5 border-b-2 px-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring',
              view === item.value ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {item.label}
            {item.value === 'task' && openTaskCount > 0 && (
              <span className="rounded-sm bg-secondary px-1.5 font-mono text-[0.6875rem] text-foreground">{openTaskCount}</span>
            )}
          </button>
        ))}
      </div>

      {view === 'task' ? (
        <TaskBoard channel={channel} viewer={viewer} activeThreadId={activeThreadId} onOpenThread={onOpenThread} />
      ) : (
      <>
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
      )}
    </>
  )
}
