'use client'

import { createContext, use, useLayoutEffect, useRef, useState } from 'react'
import { parseAsString, parseAsStringLiteral, useQueryStates } from 'nuqs'
import { CalendarClock, FolderKanban, Inbox, ListChecks } from 'lucide-react'
import type { WorkspaceActor } from '@/lib/types'

const VIEWS = ['messaggi', 'task', 'posta', 'lavoro', 'progetti', 'programmati'] as const
export type View = (typeof VIEWS)[number]
export type DirectoryScope = 'agents' | 'people' | 'channel'
export const DESTINATIONS = [
  { key: 'posta', title: 'In arrivo', icon: Inbox },
  { key: 'lavoro', title: 'Il mio lavoro', icon: ListChecks },
  { key: 'progetti', title: 'Progetti', icon: FolderKanban },
  { key: 'programmati', title: 'Programmati', icon: CalendarClock },
] as const

export function useLocationState() {
  // Jump positions belong to this window. A copied URL contains only the ID,
  // never the private text used to find it or the viewer's unread position.
  const [jump, setJump] = useState<{ id: string; match?: string; unread?: string } | null>(null)
  const returnFocus = useRef<HTMLElement | null>(null)
  const [location, change] = useQueryStates(
    {
      vista: parseAsStringLiteral(VIEWS).withDefault('messaggi'),
      thread: parseAsString,
      progetto: parseAsString,
      persona: parseAsString,
    },
    { history: 'push' },
  )
  useLayoutEffect(() => {
    if (location.thread) return
    const trigger = returnFocus.current
    returnFocus.current = null
    if (trigger?.isConnected && trigger.getClientRects().length) trigger.focus({ preventScroll: true })
  }, [location.thread])
  return {
    ...location,
    jump: jump?.id === location.thread ? jump : null,
    go: (vista: View, options?: { project?: string; actor?: string }) => {
      setJump(null)
      void change({ vista, thread: null, progetto: options?.project ?? null, persona: options?.actor ?? null })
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

interface WorkspaceContext extends ReturnType<typeof useLocationState> {
  channel: string
  viewer: string
  isAdmin: boolean
  scheduledFiles: boolean
  today: string | null
  compactMenus: boolean
  activity: 'connecting' | 'live' | 'offline'
  search: (inChannel?: boolean) => void
  directory: (scope: DirectoryScope) => void
  writeTo: (actor: WorkspaceActor, channel?: string) => void
  create: (initial?: { channel?: string; project?: string; assignee?: string }) => void
  newChannel: () => void
  showNav: () => void
}

export const Navigation = createContext<WorkspaceContext | null>(null)

export function useWorkspace() {
  const workspace = use(Navigation)
  if (!workspace) throw new Error('Missing workspace')
  return workspace
}
