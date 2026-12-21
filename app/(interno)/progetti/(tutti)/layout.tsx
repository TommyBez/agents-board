import type { Metadata } from 'next'
import { Suspense } from 'react'
import type { ReactNode } from 'react'

import { ProjectsHeader } from '@/components/t-board/routes/task-headers'
import { TasksSection } from '@/components/t-board/routes/tasks-section'
import { TaskBoardSkeleton } from '@/components/t-board/skeletons'
import { ViewGrid, ViewMain } from '@/components/t-board/view-frame'

export const metadata: Metadata = { title: 'Progetti — T-Board' }

export default function ProjectsLayout({ children }: { children: ReactNode }) {
  return (
    <ViewGrid header={<ProjectsHeader />}>
      <ViewMain>
        <Suspense fallback={<TaskBoardSkeleton />}>
          <TasksSection mode={{ kind: 'all' }} />
        </Suspense>
      </ViewMain>
      {children}
    </ViewGrid>
  )
}
