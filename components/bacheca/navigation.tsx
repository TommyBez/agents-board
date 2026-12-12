'use client'

import { createContext, use, useLayoutEffect, useRef, useState } from 'react'
import { parseAsString, parseAsStringLiteral, useQueryStates } from 'nuqs'
import { CalendarClock, FolderKanban, Inbox, ListChecks, type LucideIcon } from 'lucide-react'
import { ROUTE_KEYS, WORKSPACE_VIEWS, type WorkspaceView } from '@/lib/channels/routes'

type View = WorkspaceView
type Pane = 'channel' | 'inbox' | 'tasks' | 'scheduled'
/** Which tasks a task board lists. */
type TaskScope = 'channel' | 'mine' | 'all'

/** Where each view renders. Destinations also appear in the sidebar and in search. */
export const VIEWS: Record<View, { pane: Pane; tasks?: TaskScope; title?: string; icon?: LucideIcon }> = {
  messaggi: { pane: 'channel' },
  task: { pane: 'channel', tasks: 'channel' },
  posta: { pane: 'inbox', title: 'In arrivo', icon: Inbox },
  lavoro: { pane: 'tasks', tasks: 'mine', title: 'Il mio lavoro', icon: ListChecks },
  progetti: { pane: 'tasks', tasks: 'all', title: 'Progetti', icon: FolderKanban },
  programmati: { pane: 'scheduled', title: 'Programmati', icon: CalendarClock },
}

export const DESTINATIONS = WORKSPACE_VIEWS.flatMap((key) => {
  const { title, icon } = VIEWS[key]
  return title && icon ? [{ key, title, icon }] : []
})

export function useRouteState(channel: string) {
  // Jump positions belong to this window. A copied URL contains only the ID,
  // never the private text used to find it or the viewer's unread position.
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
    go: (view: View, options?: { project?: string; actor?: string }) => {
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

/** The channel in the path and the view, thread, project and actor in the query. */
export function useRoute() {
  const route = use(Route)
  if (!route) throw new Error('Missing route')
  return route
}
