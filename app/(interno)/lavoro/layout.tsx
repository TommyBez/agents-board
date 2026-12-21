import type { Metadata } from 'next'
import { Suspense } from 'react'
import type { ReactNode } from 'react'

import { WorkHeader } from '@/components/t-board/routes/task-headers'
import { TasksSection } from '@/components/t-board/routes/tasks-section'
import { TaskBoardSkeleton } from '@/components/t-board/skeletons'
import { ViewGrid, ViewMain } from '@/components/t-board/view-frame'

export const metadata: Metadata = { title: 'Il mio lavoro — T-Board' }

export default function WorkLayout({ children }: { children: ReactNode }) {
  return (
    <ViewGrid header={<WorkHeader />}>
      <ViewMain>
        <Suspense fallback={<TaskBoardSkeleton />}>
          <TasksSection mode={{ kind: 'mine' }} />
        </Suspense>
      </ViewMain>
      {children}
    </ViewGrid>
  )
}
