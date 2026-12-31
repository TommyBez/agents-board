import { Suspense } from 'react'
import type { ReactNode } from 'react'

import { TasksSection } from '@/components/t-board/routes/tasks-section'
import { TaskBoardSkeleton } from '@/components/t-board/skeletons'
import { ViewMain } from '@/components/t-board/view-frame'

interface ChannelTasksLayoutProps {
  params: Promise<{ space: string; channel: string }>
  children: ReactNode
}

export default function ChannelTasksLayout({ params, children }: ChannelTasksLayoutProps) {
  return (
    <>
      <ViewMain>
        <Suspense fallback={<TaskBoardSkeleton />}>
          {params.then(({ space, channel }) => (
            <TasksSection space={space} mode={{ kind: 'channel', channel }} />
          ))}
        </Suspense>
      </ViewMain>
      {children}
    </>
  )
}
