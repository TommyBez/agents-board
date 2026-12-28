import type { Metadata } from 'next'
import { Suspense } from 'react'
import type { ReactNode } from 'react'

import { WorkHeader } from '@/components/t-board/routes/task-headers'
import { TasksSection } from '@/components/t-board/routes/tasks-section'
import { TaskBoardSkeleton } from '@/components/t-board/skeletons'
import { ViewGrid, ViewMain } from '@/components/t-board/view-frame'

export const metadata: Metadata = { title: 'Il mio lavoro — T-Board' }

interface WorkLayoutProps {
  params: Promise<{ space: string }>
  children: ReactNode
}

export default function WorkLayout({ params, children }: WorkLayoutProps) {
  const space = params.then((value) => value.space)
  return (
    <ViewGrid header={<WorkHeader space={space} />}>
      <ViewMain>
        <Suspense fallback={<TaskBoardSkeleton />}>
          {space.then((slug) => (
            <TasksSection space={slug} mode={{ kind: 'mine' }} />
          ))}
        </Suspense>
      </ViewMain>
      {children}
    </ViewGrid>
  )
}
