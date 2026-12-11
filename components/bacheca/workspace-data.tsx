'use client'

import { createContext, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import useSWR, { useSWRConfig } from 'swr'
import { HOME_PATH } from '@/lib/channels/policy'
import type { PeopleResponse } from '@/lib/mentions'
import { isFinished } from '@/lib/tasks/policy'
import type { ChannelMembersView, ChatMessage, ChatTask, ChatThread } from '@/lib/types'
import { channelKey, membersKey, peopleKey, tasksKey, threadKey, workspaceKey, type ThreadData, type WorkspaceData } from '@/lib/workspace'

export const WorkspaceDirectory = createContext<WorkspaceData | undefined>(undefined)

export function DirectoryProvider({ children }: { children: ReactNode }) {
  const { data } = useSWR<WorkspaceData | null>(workspaceKey)
  if (data === null) {
    return (
      <p className="p-6 text-sm" role="alert">
        <Link href="/" className="underline">Accedi di nuovo per aprire la bacheca.</Link>
      </p>
    )
  }
  return <WorkspaceDirectory value={data}>{children}</WorkspaceDirectory>
}

export interface TaskList {
  items: ChatTask[]
  open: ChatTask[]
  loading: boolean
  failed: boolean
}

function taskRefreshInterval(tasks?: ChatTask[] | null) {
  return tasks?.some((task) => task.state === 'claimed') ? 2_000 : 5_000
}

export function useChannel(channel: string) {
  const threads = useSWR<ChatThread[] | null>(channelKey(channel))
  const members = useSWR<ChannelMembersView | null>(membersKey(channel))
  const tasks = useSWR<ChatTask[] | null>(tasksKey(channel), { refreshInterval: taskRefreshInterval })

  if (threads.data === null || members.data === null || tasks.data === null) return null
  const items = tasks.data ?? []
  return {
    members: members.data,
    threads: threads.data ?? [],
    failed: Boolean(threads.error),
    tasks: {
      items,
      open: items.filter((task) => !isFinished(task.state)),
      loading: tasks.isLoading,
      failed: Boolean(tasks.error),
    } satisfies TaskList,
  }
}

export function useThread(id: string) {
  return useSWR<ThreadData | null>(threadKey(id), { refreshInterval: 1_500 })
}

export function usePeople(channel: string) {
  const { data, isLoading } = useSWR<PeopleResponse | null>(peopleKey(channel), { refreshInterval: 60_000 })
  return { data: data ?? undefined, isLoading }
}

export function useChannelExit() {
  const router = useRouter()
  const { mutate } = useSWRConfig()
  return (warning?: string) => {
    if (warning) window.alert(warning)
    router.replace(HOME_PATH)
    return mutate(workspaceKey)
  }
}

export function useWorkspaceUpdates() {
  const { mutate } = useSWRConfig()
  const refresh = (...keys: string[]) => Promise.all(keys.map((key) => mutate(key)))
  return {
    members: (channel: string) => refresh(membersKey(channel), peopleKey(channel)),
    posted: (channel: string, replyTo?: string) =>
      replyTo ? refresh(channelKey(channel), threadKey(replyTo), tasksKey(channel)) : refresh(channelKey(channel), workspaceKey),
    reacted: (message: ChatMessage, threadId?: string) =>
      refresh(channelKey(message.channel), threadKey(threadId ?? message.re ?? message.id)),
    createdTask: (channel: string) => refresh(tasksKey(channel), channelKey(channel), workspaceKey),
    changedTask: (task: ChatTask) => refresh(tasksKey(task.channel), channelKey(task.channel), threadKey(task.id)),
  }
}
