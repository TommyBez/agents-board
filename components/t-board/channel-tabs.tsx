'use client'

import { ListChecks, MessageSquare, Users } from 'lucide-react'
import Link from 'next/link'
import { useSelectedLayoutSegment } from 'next/navigation'
import type { ReactNode } from 'react'

import { channelPath, channelTasksPath } from '@/lib/channels/routes'
import { cn } from '@/lib/utils'

import { PeopleButton } from './people-dialog'
import { useChannel } from './workspace-data'

export const ChannelTabs = ({ taskCount }: { taskCount: ReactNode }) => {
  const channel = useChannel()
  const tasks = useSelectedLayoutSegment() === 'task'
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
      <div className={cn('ml-auto flex', !tasks && '@5xl:hidden')}>
        <PeopleButton scope="channel" aria-label="Persone e agenti nel canale" title="Persone e agenti nel canale" className="icon-btn">
          <Users />
        </PeopleButton>
      </div>
    </div>
  )
}
