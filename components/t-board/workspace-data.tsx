'use client'

import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import Link from 'next/link'
import useSWR, { useSWRConfig } from 'swr'
import useSWRInfinite, { unstable_serialize } from 'swr/infinite'
import { useBoardActivity } from '@/components/use-board-activity'
import { fetchJson } from '@/lib/fetcher'
import type { InboxView } from '@/lib/inbox/model'
import type { WorkspaceActor } from '@/lib/types'
import {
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
  type Key,
  type Page,
  type ThreadData,
  type WorkspaceData,
} from '@/lib/workspace'

interface DirectoryData {
  channels: WorkspaceData['channels'] | undefined
  actors: WorkspaceActor[]
  byHandle: ReadonlyMap<string, WorkspaceActor>
}
const WorkspaceDirectory = createContext<DirectoryData | null>(null)
type ListRefresh = () => Promise<unknown>
const Lists = createContext<Map<string, ListRefresh | null> | null>(null)

function useData<T>(key: Key<T> | null) {
  return useSWR<T | null>(key)
}

export function DirectoryProvider({ actors: initial, children }: { actors: WorkspaceActor[]; children: ReactNode }) {
  const [lists] = useState(() => new Map<string, ListRefresh | null>())
  const { data } = useData(workspaceKey)
  const channels = data?.channels
  const actors = data?.actors ?? initial
  const directory = useMemo(
    () => ({ channels, actors, byHandle: new Map(actors.map((actor) => [actor.handle, actor])) }),
    [channels, actors],
  )
  if (data === null) {
    return (
      <p className="p-6 text-sm" role="alert">
        <Link href="/" className="underline">
          Accedi di nuovo per aprire T-Board.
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

export function useDirectory() {
  const directory = use(WorkspaceDirectory)
  if (!directory) throw new Error('Missing directory')
  return directory
}

export function usePages<T extends Page<unknown>>(url: (after?: string) => Key<T>, stable = false) {
  const lists = use(Lists)
  const { fallback } = useSWRConfig()
  const key = url()
  const { data, error, mutate, size, setSize, isValidating } = useSWRInfinite<T | null>(
    (index, previous) => {
      if (!index) return key
      return previous?.next ? url(previous.next) : null
    },
    fetchJson<T>,
    {
      revalidateAll: !stable,
      revalidateFirstPage: !stable,
      revalidateOnMount: true,
      fallbackData: fallback?.[key] ? [fallback[key]] : undefined,
    },
  )
  useEffect(() => {
    lists?.set(key, mutate)
    return () => {
      if (lists?.get(key) === mutate) lists.set(key, null)
    }
  }, [key, lists, mutate])
  const pages = useMemo(() => data?.filter((page): page is T => page !== null) ?? [], [data])
  const items = useMemo(() => pages.flatMap((page) => page.items) as T['items'], [pages])
  return {
    pages,
    items,
    first: pages[0],
    denied: Boolean(data?.includes(null)),
    loading: !data && !error,
    failed: Boolean(error),
    loadingMore: Boolean(isValidating && size > pages.length),
    more: Boolean(pages.at(-1)?.next),
    next: useCallback(() => {
      void setSize(size + 1)
    }, [setSize, size]),
    retry: () => void mutate(),
  }
}

export function useStream(channel: string) {
  return usePages((after) => channelKey(channel, after))
}

export function useTasks(channel = '', project?: string) {
  return usePages((after) => tasksKey(channel, after, project))
}

export function useInbox(view: InboxView) {
  return usePages((after) => inboxKey(view, after))
}

export function useMembers(channel: string) {
  return useData(membersKey(channel))
}

export function useThread(id: string) {
  const list = usePages((after) => threadKey(id, after), true)
  const { first, items, denied } = list
  const data = useMemo((): ThreadData | null | undefined => {
    if (denied) return null
    if (!first) return undefined
    const { root, source, task, dependencies } = first
    const replies = Array.from(new Map(items.map((reply) => [reply.id, reply])).values())
    return { root, source, task, dependencies, replies }
  }, [first, items, denied])
  return { ...list, data }
}

export function usePeople(channel: string | null) {
  const { data, isLoading, error } = useData(channel ? peopleKey(channel) : null)
  return { data: data ?? undefined, isLoading, error }
}

export function useFollowedChannels() {
  return useData(followsKey).data
}

export function useThreadFollow(id: string | undefined) {
  return useData(id ? threadFollowKey(id) : null).data
}

export function useSchedules() {
  return useData(schedulesKey)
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

export function useActivity() {
  const refresh = useRefresh()
  const onChange = useCallback(() => void refresh(REFRESH.all), [refresh])
  return useBoardActivity(onChange)
}
