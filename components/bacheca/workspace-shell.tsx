'use client'

import { useState } from 'react'
import { useShortcut } from '@ui-sdk/react/shortcuts'
import { Dialog, DialogBackdrop, DialogContent, DialogTitle } from '@ui-sdk/react/dialog'
import { SWRConfig } from 'swr'
import { fetchJson } from '@/lib/fetcher'
import type { WorkspaceActor } from '@/lib/types'
import { ChannelView } from './channel-view'
import { Composer } from './composer'
import { Directory } from './directory'
import { Inbox, Scheduled } from './inbox'
import { Navigation, useLocationState, type DirectoryScope } from './navigation'
import { Search } from './search'
import { NewChannel, Sidebar } from './sidebar'
import { TaskBoard } from './task-board'
import { TaskComposer, type TaskSeed } from './task-composer'
import { ThreadPanel } from './thread-panel'
import { useLocalDay } from './use-local-day'
import { useMedia } from './use-media'
import { Notifications } from './ui'
import { DirectoryProvider, useActivity } from './workspace-data'

interface ShellProps {
  channel: string
  viewer: string
  isAdmin: boolean
  scheduledFiles: boolean
}
type Overlay =
  | { kind: 'search'; scoped: boolean }
  | { kind: 'task'; seed: TaskSeed }
  | { kind: 'channel' }
  | { kind: 'navigation' }
  | { kind: 'directory'; scope: DirectoryScope }
  | { kind: 'message'; actor: WorkspaceActor; channel: string }

export function WorkspaceShell({ fallback, ...props }: ShellProps & { fallback: Record<string, unknown> }) {
  return (
    <SWRConfig
      key={props.viewer}
      value={{ provider: () => new Map(), fallback, fetcher: fetchJson, refreshInterval: 60_000, dedupingInterval: 1_000 }}
    >
      <DirectoryProvider>
        <Workspace key={props.channel} {...props} />
      </DirectoryProvider>
    </SWRConfig>
  )
}

function Workspace(props: ShellProps) {
  const location = useLocationState()
  const standalone = useMedia('(width < 64rem)')
  const compactMenus = useMedia('(hover: none), (pointer: coarse), (max-width: 767px)')
  const activity = useActivity()
  const today = useLocalDay()
  const [overlay, setOverlay] = useState<Overlay | null>(null)
  const close = () => setOverlay(null)
  const search = (scoped = false) => setOverlay({ kind: 'search', scoped })
  const create = (seed: TaskSeed = {}) => setOverlay({ kind: 'task', seed })
  useShortcut('mod+k', () => search(), { when: () => !overlay, description: 'Cerca in Bacheca' })
  useShortcut('mod+shift+enter', () => create(), { when: () => !overlay, description: 'Crea un task' })
  const { thread, vista } = location
  return (
    <Navigation
      value={{
        ...props,
        ...location,
        activity,
        today,
        compactMenus,
        search,
        create,
        directory: (scope) => setOverlay({ kind: 'directory', scope }),
        writeTo: (actor, channel = props.channel) => setOverlay({ kind: 'message', actor, channel }),
        newChannel: () => setOverlay({ kind: 'channel' }),
        showNav: () => setOverlay({ kind: 'navigation' }),
      }}
    >
      <div className="flex h-dvh min-h-0 overflow-hidden bg-background">
        <nav
          className="hidden w-[226px] shrink-0 flex-col border-r border-sidebar-border bg-sidebar md:flex xl:w-[248px]"
          aria-label="Workspace"
        >
          <Sidebar />
        </nav>
        <main className={`min-w-0 flex-1 flex-col ${thread ? 'hidden lg:flex' : 'flex'}`}>
          {vista === 'posta' ? (
            <Inbox />
          ) : vista === 'programmati' ? (
            <Scheduled />
          ) : vista === 'progetti' || vista === 'lavoro' ? (
            <TaskBoard key={JSON.stringify([vista, location.persona, location.progetto])} />
          ) : (
            <ChannelView />
          )}
        </main>
        {thread && (
          <div
            role={standalone ? 'main' : 'complementary'}
            aria-label="Conversazione"
            className="flex min-w-0 flex-1 flex-col border-l bg-card lg:w-[clamp(390px,35vw,590px)] lg:shrink-0 lg:flex-none"
          >
            <ThreadPanel key={JSON.stringify([thread, location.jump])} id={thread} standalone={standalone} />
          </div>
        )}
      </div>
      {overlay?.kind === 'navigation' && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) close()
          }}
        >
          <DialogBackdrop className="overlay" />
          <DialogContent className="fixed inset-y-0 left-0 z-50 m-0 flex h-dvh w-[min(88vw,320px)] flex-col border-r bg-sidebar outline-none">
            <DialogTitle className="sr-only">Navigazione</DialogTitle>
            <Sidebar onNavigate={close} />
          </DialogContent>
        </Dialog>
      )}
      {overlay?.kind === 'search' && <Search inChannel={overlay.scoped} onClose={close} />}
      {overlay?.kind === 'directory' && <Directory scope={overlay.scope} onClose={close} />}
      {overlay?.kind === 'message' && <Composer channel={overlay.channel} address={{ actor: overlay.actor, onClose: close }} />}
      {overlay?.kind === 'task' && <TaskComposer seed={overlay.seed} onClose={close} />}
      {overlay?.kind === 'channel' && <NewChannel onClose={close} />}
      <Notifications />
    </Navigation>
  )
}
