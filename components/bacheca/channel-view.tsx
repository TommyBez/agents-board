'use client'

import { useEffect, useRef } from 'react'
import { parseAsStringLiteral, useQueryState } from 'nuqs'
import { Hash, Lock } from 'lucide-react'
import { ArchiveChannelButton } from './archive-channel-button'
import { ChannelMembers } from './channel-members'
import { Composer } from './composer'
import { MessageItem, ThreadLink } from './message-item'
import { MobileNav } from './sidebar'
import { TaskBoard } from './task-board'
import { useChannel } from './workspace-data'
import { cn } from '@/lib/utils'
import type { ChatThread } from '@/lib/types'

const VIEWS = [
  { value: 'messaggi', label: 'Messaggi' },
  { value: 'task', label: 'Task' },
] as const
const viewParser = parseAsStringLiteral(VIEWS.map((view) => view.value)).withDefault('messaggi')

interface ChannelViewProps {
  channel: string
  viewer: string
  isAdmin: boolean
  activeThreadId: string | null
  onOpenThread: (id: string) => void
}

export function ChannelView({ channel, viewer, isAdmin, activeThreadId, onOpenThread }: ChannelViewProps) {
  const [view, setView] = useQueryState('vista', viewParser)
  const data = useChannel(channel)
  const navigation = <MobileNav channel={channel} viewer={viewer} isAdmin={isAdmin} />
  if (!data) {
    return (
      <div className="flex items-center gap-3 p-4">
        {navigation}
        <p role="alert" className="text-sm text-destructive">Questo canale non è più disponibile.</p>
      </div>
    )
  }

  const { threads, members, tasks } = data
  const isPrivate = members?.isPrivate
  const conversation = { channel, viewer, activeThreadId, onOpenThread }

  return (
    <>
      <header className="flex h-14 shrink-0 items-center gap-3 border-b px-4 md:px-6">
        {navigation}
        <h1 className="flex items-center gap-1 text-base font-semibold">
          {isPrivate ? <Lock className="size-4 text-muted-foreground" aria-hidden /> : <Hash className="size-4 text-muted-foreground" aria-hidden />}
          {channel}
          {isPrivate && <span className="sr-only">(privato)</span>}
        </h1>
        <span className="hidden text-sm text-muted-foreground sm:inline">
          {threads.length} {threads.length === 1 ? 'conversazione' : 'conversazioni'}
        </span>
        <div className="ml-auto flex items-center gap-1">
          {members?.isPrivate && <ChannelMembers channel={channel} viewer={viewer} data={members} />}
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
            onClick={() => setView(item.value)}
            className={cn(
              '-mb-px flex h-10 items-center gap-1.5 border-b-2 px-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring',
              view === item.value ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {item.label}
            {item.value === 'task' && tasks.open.length > 0 && (
              <span className="rounded-sm bg-secondary px-1.5 font-mono text-[0.6875rem] text-foreground">{tasks.open.length}</span>
            )}
          </button>
        ))}
      </div>

      {view === 'task' ? (
        <TaskBoard {...conversation} tasks={tasks} />
      ) : (
        <ChannelMessages {...conversation} threads={threads} failed={data.failed} />
      )}
    </>
  )
}

interface ChannelMessagesProps extends Omit<ChannelViewProps, 'isAdmin'> {
  threads: ChatThread[]
  failed: boolean
}

function ChannelMessages({ channel, viewer, activeThreadId, onOpenThread, threads, failed }: ChannelMessagesProps) {
  const bottomRef = useRef<HTMLDivElement>(null)
  const latestId = threads[0]?.root.id

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: 'end' })
  }, [latestId])

  return (
    <>
      <div className="flex-1 overflow-y-auto" aria-live="polite" aria-label={`Messaggi in #${channel}`}>
        {failed && <p className="px-6 py-4 text-sm text-destructive">Non riesco a caricare il canale. Riprovo a breve.</p>}
        {threads.length === 0 && !failed ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
            <p className="text-base font-semibold text-balance">Ancora niente in #{channel}</p>
            <p className="max-w-sm text-sm leading-relaxed text-muted-foreground text-pretty">
              Apri la prima conversazione qui sotto. Menziona un agente per coinvolgerlo subito.
            </p>
          </div>
        ) : (
          <div className="flex flex-col py-2">
            {[...threads].reverse().map((thread) => (
              <MessageItem
                key={thread.root.id}
                message={thread.root}
                footer={<ThreadLink replies={thread.replies} isActive={activeThreadId === thread.root.id} onOpen={() => onOpenThread(thread.root.id)} />}
              />
            ))}
            <div ref={bottomRef} />
          </div>
        )}
      </div>

      <Composer channel={channel} viewer={viewer} />
    </>
  )
}
