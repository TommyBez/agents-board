'use client'

import { ListChecks, MessageSquare, Plus } from 'lucide-react'
import Link from 'next/link'
import { useSelectedLayoutSegment } from 'next/navigation'
import type { ReactNode } from 'react'

import { channelPath, channelTasksPath } from '@/lib/channels/routes'
import type { Directory } from '@/lib/types'
import { cn } from '@/lib/utils'

import { NewTaskButton } from './task-composer'

const TASKS = 'task'

interface ChannelTabsProps {
  channel: string
  taskCount: ReactNode
  people: ReactNode
}

export const ChannelTabs = ({ channel, taskCount, people }: ChannelTabsProps) => {
  const tasks = useSelectedLayoutSegment() === TASKS
  return (
    <div className="flex items-center gap-6 px-4 sm:px-6">
      <Link href={channelPath(channel)} scroll={false} className="tab" aria-current={tasks ? undefined : 'page'}>
        <MessageSquare />
        Messaggi
      </Link>
      <Link href={channelTasksPath(channel)} scroll={false} className="tab" aria-current={tasks ? 'page' : undefined}>
        <ListChecks />
        Task
        {taskCount}
      </Link>
      <div className={cn('ml-auto flex', !tasks && '@5xl:hidden')}>{people}</div>
    </div>
  )
}

export const ChannelTaskButton = ({ channel, directory }: { channel: string; directory: Promise<Directory> }) => {
  const tasks = useSelectedLayoutSegment() === TASKS
  return (
    <NewTaskButton
      seed={{ channel }}
      directory={directory}
      base={tasks ? channelTasksPath(channel) : channelPath(channel)}
      className="button primary ml-1.5 px-2.5 @md:ml-3 @md:px-3"
      aria-label="Nuovo task"
      title="Nuovo task"
    >
      <Plus />
      <span className="hidden @md:inline">Nuovo task</span>
    </NewTaskButton>
  )
}
