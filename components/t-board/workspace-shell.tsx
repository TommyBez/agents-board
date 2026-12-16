'use client'

import { useCallback, useState, type ReactNode } from 'react'
import { useParams } from 'next/navigation'
import { useShortcut } from '@ui-sdk/react/shortcuts'
import { Dialog, DialogBackdrop, DialogContent, DialogTitle } from '@ui-sdk/react/dialog'
import { SWRConfig } from 'swr'
import { HOME_CHANNEL } from '@/lib/channels/policy'
import { fetchJson } from '@/lib/fetcher'
import type { WorkspaceActor } from '@/lib/types'
import { ChannelView } from './channel-view'
import { DirectMessageDialog } from './composer'
import { EnvironmentContext } from './environment'
import { Inbox, Scheduled } from './inbox'
import { useLocalDay } from './dates'
import { Route, useRouteState, VIEWS } from './navigation'
import { Overlays, type OverlayOpeners, type PeopleScope, type TaskSeed } from './overlays'
import { PeopleDialog } from './people-dialog'
import { Search } from './search'
import { NewChannel, Sidebar } from './sidebar'
import { TaskBoard } from './task-board'
import { TaskComposer } from './task-composer'
import { ThreadPanel } from './thread-panel'
import { useMedia } from './use-media'
import { Notifications } from './ui'
import { DirectoryProvider, useActivity } from './workspace-data'
import { Seed } from './workspace-seed'

interface ShellProps {
  viewer: string
  isAdmin: boolean
  scheduledFiles: boolean
}
type Overlay =
  | { kind: 'search'; scoped: boolean }
  | { kind: 'task'; seed: TaskSeed }
  | { kind: 'channel' }
  | { kind: 'navigation' }
  | { kind: 'people'; scope: PeopleScope }
  | { kind: 'message'; actor: WorkspaceActor; channel: string }

export function WorkspaceShell({ actors, children, ...props }: ShellProps & { actors: WorkspaceActor[]; children: ReactNode }) {
  const [fallback, setFallback] = useState<Record<string, unknown>>({})
  const seed = useCallback((data: Record<string, unknown>) => setFallback((current) => ({ ...current, ...data })), [])
  return (
    <SWRConfig
      key={props.viewer}
      value={{
        provider: () => new Map(),
        fallback,
        fetcher: fetchJson,
        dedupingInterval: 1_000,
      }}
    >
      <DirectoryProvider actors={actors}>
        <Workspace {...props} />
      </DirectoryProvider>
      <Seed value={seed}>{children}</Seed>
    </SWRConfig>
  )
}

function Workspace(props: ShellProps) {
  const params = useParams<{ channel?: string }>()
  const [channel, setChannel] = useState(params.channel ?? HOME_CHANNEL)
  if (params.channel && params.channel !== channel) setChannel(params.channel)
  const route = useRouteState(channel)
  const standalone = useMedia('(width < 64rem)')
  const compactMenus = useMedia('(hover: none), (pointer: coarse), (max-width: 767px)')
  const activity = useActivity()
  const today = useLocalDay()
  const [opened, setOpened] = useState<{ channel: string; overlay: Overlay } | null>(null)
  const overlay = opened?.channel === channel ? opened.overlay : null
  const setOverlay = (overlay: Overlay) => setOpened({ channel, overlay })
  const close = () => setOpened(null)
  const openers: OverlayOpeners = {
    search: (scoped = false) => setOverlay({ kind: 'search', scoped }),
    create: (seed = {}) => setOverlay({ kind: 'task', seed }),
    showPeople: (scope) => setOverlay({ kind: 'people', scope }),
    writeTo: (actor, to = channel) => setOverlay({ kind: 'message', actor, channel: to }),
    newChannel: () => setOverlay({ kind: 'channel' }),
    showNav: () => setOverlay({ kind: 'navigation' }),
  }
  useShortcut('mod+k', () => openers.search(), { when: () => !overlay, description: 'Cerca in T-Board' })
  useShortcut('mod+shift+enter', () => openers.create(), { when: () => !overlay, description: 'Crea un task' })
  const { thread, view } = route
  const { pane } = VIEWS[view]
  return (
    <EnvironmentContext value={{ ...props, activity, today, compactMenus }}>
      <Route value={route}>
        <Overlays value={openers}>
          <div className="flex h-dvh min-h-0 overflow-hidden bg-background">
            <nav
              className="hidden w-[226px] shrink-0 flex-col border-r border-sidebar-border bg-sidebar md:flex xl:w-[248px]"
              aria-label="Workspace"
            >
              <Sidebar />
            </nav>
            <main key={channel} className={`min-w-0 flex-1 flex-col ${thread ? 'hidden lg:flex' : 'flex'}`}>
              {pane === 'inbox' ? (
                <Inbox />
              ) : pane === 'scheduled' ? (
                <Scheduled />
              ) : pane === 'tasks' ? (
                <TaskBoard key={JSON.stringify([view, route.actor, route.project])} />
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
                <ThreadPanel key={JSON.stringify([thread, route.jump])} id={thread} standalone={standalone} />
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
          {overlay?.kind === 'people' && <PeopleDialog scope={overlay.scope} onClose={close} />}
          {overlay?.kind === 'message' && <DirectMessageDialog actor={overlay.actor} channel={overlay.channel} onClose={close} />}
          {overlay?.kind === 'task' && <TaskComposer seed={overlay.seed} onClose={close} />}
          {overlay?.kind === 'channel' && <NewChannel onClose={close} />}
          <Notifications />
        </Overlays>
      </Route>
    </EnvironmentContext>
  )
}
