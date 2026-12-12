'use client'

import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import useSWR, { useSWRConfig } from 'swr'
import useSWRInfinite, { unstable_serialize } from 'swr/infinite'
import { HOME_PATH } from '@/lib/channels/routes'
import { fetchJson } from '@/lib/fetcher'
import type { InboxData, InboxView } from '@/lib/inbox/model'
import type { PeopleResponse } from '@/lib/mentions'
import type { ChannelMembersView, WorkspaceActor } from '@/lib/types'
import {
  activityKey,
  channelKey,
  followsKey,
  inboxKey,
  membersKey,
  peopleKey,
  REFRESH,
  schedulesKey,
  tasksKey,
  threadFollowKey,
  threadKey,
  workspaceKey,
  type ActivityPage,
  type Schedule,
  type TasksPage,
  type ThreadData,
  type ThreadPage,
  type WorkspaceData,
} from '@/lib/workspace'

type DirectoryData = WorkspaceData & { byHandle: ReadonlyMap<string, WorkspaceActor> }
export const WorkspaceDirectory = createContext<DirectoryData | undefined>(undefined)
type ListRefresh = () => Promise<unknown>
const Lists = createContext<Map<string, ListRefresh | null> | null>(null)

export function DirectoryProvider({ children }: { children: ReactNode }) {
  const [lists] = useState(() => new Map<string, ListRefresh | null>())
  const { data } = useSWR<WorkspaceData | null>(workspaceKey)
  const directory = useMemo(
    () => (data ? { ...data, byHandle: new Map(data.actors.map((actor) => [actor.handle, actor])) } : undefined),
    [data],
  )
  if (data === null) {
    return (
      <p className="p-6 text-sm" role="alert">
        <Link href="/" className="underline">
          Accedi di nuovo per aprire la bacheca.
        </Link>
      </p>
    )
  }
  return (
    <WorkspaceDirectory value={directory}>
      <Lists value={lists}>{children}</Lists>
    </WorkspaceDirectory>
  )
}

// Cursors are opaque and can move after a new message. Revalidate the whole loaded
// sequence so the next page always starts where the previous one actually ended.
function useCursorPages<T>(url: (cursor?: string) => string, cursor: (page: T) => string | null, stable = false) {
  const lists = use(Lists)
  const { fallback } = useSWRConfig()
  const key = url()
  const { data, error, mutate, size, setSize, isValidating } = useSWRInfinite<T | null>(
    (index, previous) => {
      if (!index) return key
      const next = previous && cursor(previous)
      return next ? url(next) : null
    },
    fetchJson<T>,
    {
      revalidateAll: !stable,
      revalidateFirstPage: !stable,
      revalidateOnMount: true,
      fallbackData: fallback?.[key] ? [fallback[key]] : undefined,
    },
  )
  // SWR excludes infinite lists from filtered mutations. Keep their keys for
  // this viewer, including inactive tabs. Invalidating those also drops any
  // deduped request made before an item was moved from another tab.
  // The bound infinite mutator refreshes every loaded page on a live change.
  // Stable reply cursors can still append a page without refetching the whole thread.
  useEffect(() => {
    lists?.set(key, mutate)
    return () => {
      if (lists?.get(key) === mutate) lists.set(key, null)
    }
  }, [key, lists, mutate])
  const pages = useMemo(() => data?.filter((page): page is T => page !== null) ?? [], [data])
  const last = pages.at(-1)
  return {
    pages,
    first: pages[0],
    denied: Boolean(data?.includes(null)),
    loading: !data && !error,
    failed: Boolean(error),
    loadingMore: Boolean(isValidating && size > pages.length),
    more: Boolean(last && cursor(last)),
    next: useCallback(() => {
      void setSize(size + 1)
    }, [setSize, size]),
    retry: () => void mutate(),
  }
}

export function usePages<T extends { items: unknown[] }>(url: (cursor?: string) => string, cursor: (page: T) => string | null) {
  const list = useCursorPages(url, cursor)
  const items = useMemo(() => list.pages.flatMap((page) => page.items) as T['items'], [list.pages])
  return { ...list, items }
}

export function useStream(channel: string) {
  return usePages<ThreadPage>(
    (before) => channelKey(channel, before),
    (page) => page.older,
  )
}

export function useTasks(channel = '', project?: string) {
  return usePages<TasksPage>(
    (after) => tasksKey(channel, after, project),
    (page) => page.next,
  )
}

export function useInbox(view: InboxView) {
  return usePages<InboxData>(
    (before) => inboxKey(view, before),
    (page) => page.older,
  )
}

export function useMembers(channel: string) {
  return useSWR<ChannelMembersView | null>(membersKey(channel))
}

export function useThread(id: string) {
  const list = useCursorPages<ThreadData>(
    (after) => threadKey(id, after),
    (page) => page.nextAfter,
    true,
  )
  const { pages, denied } = list
  const data = useMemo(() => {
    if (denied) return null
    if (!pages.length) return undefined
    const replies = Array.from(new Map(pages.flatMap((page) => page.replies).map((reply) => [reply.id, reply])).values())
    return { ...pages[0], replies, nextAfter: pages.at(-1)!.nextAfter }
  }, [pages, denied])
  return { ...list, data }
}

export function usePeople(channel: string | null) {
  const { data, isLoading, error } = useSWR<PeopleResponse | null>(channel ? peopleKey(channel) : null)
  return { data: data ?? undefined, isLoading, error }
}

export function useFollowedChannels() {
  return useSWR<string[] | null>(followsKey).data
}

export function useThreadFollow(id: string | undefined) {
  return useSWR<boolean | null>(id ? threadFollowKey(id) : null).data
}

export function useSchedules() {
  return useSWR<Schedule[] | null>(schedulesKey)
}

export function useChannelExit() {
  const router = useRouter()
  return () => router.replace(HOME_PATH)
}

export function useRefresh() {
  const { mutate } = useSWRConfig()
  const lists = use(Lists)
  return useCallback(
    (prefixes: readonly string[]) => {
      const match = (key: unknown) => typeof key === 'string' && prefixes.some((prefix) => key.startsWith(prefix))
      const pages = Array.from(lists?.keys() ?? []).filter(match)
      return Promise.allSettled([mutate(match), ...pages.map((key) => lists?.get(key)?.() ?? mutate(unstable_serialize(() => key)))])
    },
    [mutate, lists],
  )
}

// Board events cannot announce changes kept only in this app's database, such as private channel
// members or new people. Without a Board change, sweep everything once in this interval.
const SWEEP_MS = 60_000

export function useActivity() {
  const refresh = useRefresh()
  const [state, setState] = useState<'connecting' | 'live' | 'offline'>('connecting')
  const connect = useCallback(() => {
    const controller = new AbortController()
    const { signal } = controller
    let cursor = ''
    let failures = 0
    let timer: ReturnType<typeof setTimeout>
    let pending: ReturnType<typeof setTimeout> | undefined
    let swept = Date.now()
    const all = () => {
      swept = Date.now()
      void refresh(REFRESH.all)
    }
    async function poll() {
      const start = Date.now()
      let delay = 0
      try {
        const response = await fetch(activityKey(cursor), { cache: 'no-store', signal })
        if (signal.aborted) return
        if (response.status === 401 || response.status === 403) {
          all()
          return
        }
        if (!response.ok) throw new Error('Aggiornamenti non disponibili')
        const page: ActivityPage = await response.json()
        if (signal.aborted) return
        cursor = page.cursor ?? ''
        failures = 0
        setState('live')
        if (page.changed && !pending) {
          pending = setTimeout(() => {
            pending = undefined
            all()
          }, 350)
        } else if (!pending && Date.now() - swept >= SWEEP_MS) all()
        // Some backends answer an empty wait immediately. Never busy-loop.
        delay = Math.max(0, (page.changed && cursor ? 250 : 2500) - (Date.now() - start))
      } catch {
        if (signal.aborted) return
        setState('offline')
        delay = Math.min(30000, 1000 * 2 ** failures++)
      }
      timer = setTimeout(poll, delay)
    }
    void poll()
    return () => {
      controller.abort()
      clearTimeout(timer)
      clearTimeout(pending)
    }
  }, [refresh])

  useEffect(() => {
    let stop: (() => void) | undefined
    const reset = () => {
      stop?.()
      if (document.hidden) return
      if (!navigator.onLine) {
        setState('offline')
        return
      }
      stop = connect()
    }
    reset()
    document.addEventListener('visibilitychange', reset)
    window.addEventListener('online', reset)
    window.addEventListener('offline', reset)
    return () => {
      stop?.()
      document.removeEventListener('visibilitychange', reset)
      window.removeEventListener('online', reset)
      window.removeEventListener('offline', reset)
    }
  }, [connect])
  return state
}
