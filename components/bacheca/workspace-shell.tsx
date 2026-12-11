'use client'

import { SWRConfig } from 'swr'
import { parseAsString, useQueryState } from 'nuqs'
import { Sidebar } from './sidebar'
import { ChannelView } from './channel-view'
import { ThreadPanel } from './thread-panel'
import { DirectoryProvider } from './workspace-data'
import { fetchJson } from '@/lib/fetcher'

interface WorkspaceShellProps {
  channel: string
  viewer: string
  isAdmin: boolean
  fallback: Record<string, unknown>
}

export function WorkspaceShell({ channel, viewer, isAdmin, fallback }: WorkspaceShellProps) {
  const [threadId, setThreadId] = useQueryState('thread', parseAsString)

  return (
    <SWRConfig key={viewer} value={{ provider: () => new Map(), fallback, fetcher: fetchJson, refreshInterval: 2_500, dedupingInterval: 1_000 }}>
      <DirectoryProvider>
        <div className="flex h-dvh overflow-hidden">
          <Sidebar channel={channel} viewer={viewer} isAdmin={isAdmin} />
          <main className={`min-w-0 flex-1 flex-col ${threadId ? 'hidden lg:flex' : 'flex'}`}>
            <ChannelView channel={channel} viewer={viewer} isAdmin={isAdmin} onOpenThread={setThreadId} activeThreadId={threadId} />
          </main>
          {threadId && (
            <aside aria-label="Thread" className="flex w-full flex-col border-l bg-card lg:w-[26rem] lg:shrink-0">
              <ThreadPanel key={threadId} id={threadId} viewer={viewer} onClose={() => setThreadId(null)} />
            </aside>
          )}
        </div>
      </DirectoryProvider>
    </SWRConfig>
  )
}
