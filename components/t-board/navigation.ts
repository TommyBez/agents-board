'use client'

import { createContext, use, useLayoutEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { parseAsString, parseAsStringLiteral, useQueryStates } from 'nuqs'
import { CalendarClock, FolderKanban, Inbox, ListChecks, type LucideIcon } from 'lucide-react'
import { HOME_PATH, ROUTE_KEYS, WORKSPACE_VIEWS, type WorkspaceView } from '@/lib/channels/routes'

type Pane = 'channel' | 'inbox' | 'tasks' | 'scheduled'
type TaskScope = 'channel' | 'mine' | 'all'

export const VIEWS: Record<WorkspaceView, { pane: Pane; tasks?: TaskScope }> = {
  messaggi: { pane: 'channel' },
  task: { pane: 'channel', tasks: 'channel' },
  posta: { pane: 'inbox' },
  lavoro: { pane: 'tasks', tasks: 'mine' },
  progetti: { pane: 'tasks', tasks: 'all' },
  programmati: { pane: 'scheduled' },
}

export const PAGES = {
  posta: { title: 'In arrivo', icon: Inbox },
  lavoro: { title: 'Il mio lavoro', icon: ListChecks },
  progetti: { title: 'Progetti', icon: FolderKanban },
  programmati: { title: 'Programmati', icon: CalendarClock },
} satisfies Partial<Record<WorkspaceView, { title: string; icon: LucideIcon }>>
export type PageView = keyof typeof PAGES

export const DESTINATIONS = (Object.keys(PAGES) as PageView[]).map((key) => ({ key, ...PAGES[key] }))

export function useRouteState(channel: string) {
  const [jump, setJump] = useState<{ id: string; match?: string; unread?: string } | null>(null)
  const returnFocus = useRef<HTMLElement | null>(null)
  const [location, change] = useQueryStates(
    {
      view: parseAsStringLiteral(WORKSPACE_VIEWS).withDefault('messaggi'),
      thread: parseAsString,
      project: parseAsString,
      actor: parseAsString,
    },
    { history: 'push', urlKeys: ROUTE_KEYS },
  )
  useLayoutEffect(() => {
    if (location.thread) return
    const trigger = returnFocus.current
    returnFocus.current = null
    if (trigger?.isConnected && trigger.getClientRects().length) trigger.focus({ preventScroll: true })
  }, [location.thread])
  return {
    channel,
    ...location,
    jump: jump?.id === location.thread ? jump : null,
    go: (view: WorkspaceView, options?: { project?: string; actor?: string }) => {
      setJump(null)
      void change({ view, thread: null, project: options?.project ?? null, actor: options?.actor ?? null })
    },
    openThread: (thread: string | null, options?: { match?: string; unread?: string }) => {
      if (thread && !location.thread) {
        const trigger = document.activeElement
        returnFocus.current = trigger instanceof HTMLElement && trigger !== document.body ? trigger : null
      }
      setJump(thread && options ? { id: thread, ...options } : null)
      void change({ thread }, { history: thread ? 'push' : 'replace' })
    },
  }
}

export const Route = createContext<ReturnType<typeof useRouteState> | null>(null)

export function useRoute() {
  const route = use(Route)
  if (!route) throw new Error('Missing route')
  return route
}

export function useChannelExit() {
  const router = useRouter()
  return () => router.replace(HOME_PATH)
}
