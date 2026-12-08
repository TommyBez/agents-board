'use client'

import { SWRConfig } from 'swr'
import { parseAsString, useQueryState } from 'nuqs'
import { Sidebar } from './sidebar'
import { ChannelView } from './channel-view'
import { ThreadPanel } from './thread-panel'
import { fetchJson } from '@/lib/fetcher'

interface WorkspaceShellProps {
  channel: string
  viewer: string | null
  fallback: Record<string, unknown>
}

export function WorkspaceShell({ channel, viewer, fallback }: WorkspaceShellProps) {
  const [threadId, setThreadId] = useQueryState('thread', parseAsString)

  return (
    <SWRConfig value={{ fallback, fetcher: fetchJson, refreshInterval: 2500, dedupingInterval: 1000 }}>
      <div className="flex h-dvh overflow-hidden">
        <Sidebar channel={channel} viewer={viewer} />
        <main className={`min-w-0 flex-1 flex-col ${threadId ? 'hidden lg:flex' : 'flex'}`}>
          <ChannelView channel={channel} viewer={viewer} onOpenThread={setThreadId} activeThreadId={threadId} />
        </main>
        {threadId && (
          <aside aria-label="Thread" className="flex w-full flex-col border-l bg-card lg:w-[26rem] lg:shrink-0">
            <ThreadPanel id={threadId} channel={channel} viewer={viewer} onClose={() => setThreadId(null)} />
          </aside>
        )}
      </div>
    </SWRConfig>
  )
}
