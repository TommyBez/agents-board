'use client'

import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import useSWR, { useSWRConfig } from 'swr'
import useSWRInfinite, { unstable_serialize } from 'swr/infinite'
import { useBoardActivity } from '@/components/use-board-activity'
import { HOME_PATH } from '@/lib/channels/routes'
import { fetchJson } from '@/lib/fetcher'
import type { InboxData, InboxView } from '@/lib/inbox/model'
import type { PeopleResponse } from '@/lib/mentions'
import type { ChannelMembersView, WorkspaceActor } from '@/lib/types'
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
  type Schedule,
  type TasksPage,
  type ThreadData,
  type ThreadPage,
  type WorkspaceData,
} from '@/lib/workspace'

interface DirectoryData {
  channels: WorkspaceData['channels'] | undefined
  actors: WorkspaceActor[]
  byHandle: ReadonlyMap<string, WorkspaceActor>
}
export const WorkspaceDirectory = createContext<DirectoryData | undefined>(undefined)
type ListRefresh = () => Promise<unknown>
const Lists = createContext<Map<string, ListRefresh | null> | null>(null)

export function DirectoryProvider({ actors: initial, children }: { actors: WorkspaceActor[]; children: ReactNode }) {
  const [lists] = useState(() => new Map<string, ListRefresh | null>())
  const { data } = useSWR<WorkspaceData | null>(workspaceKey)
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

export function useActivity() {
  const refresh = useRefresh()
  const onChange = useCallback(() => void refresh(REFRESH.all), [refresh])
  return useBoardActivity(onChange)
}
