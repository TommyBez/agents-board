import type { Metadata } from 'next'
import { Suspense } from 'react'
import type { ReactNode } from 'react'

import { ProjectsHeader } from '@/components/t-board/routes/task-headers'
import { TasksSection } from '@/components/t-board/routes/tasks-section'
import { TaskBoardSkeleton } from '@/components/t-board/skeletons'
import { ViewGrid, ViewMain } from '@/components/t-board/view-frame'

export const metadata: Metadata = { title: 'Progetti — T-Board' }

interface ProjectsLayoutProps {
  params: Promise<{ space: string }>
  children: ReactNode
}

export default function ProjectsLayout({ params, children }: ProjectsLayoutProps) {
  const space = params.then((value) => value.space)
  return (
    <ViewGrid header={<ProjectsHeader space={space} />}>
      <ViewMain>
        <Suspense fallback={<TaskBoardSkeleton />}>
          {space.then((slug) => (
            <TasksSection space={slug} mode={{ kind: 'all' }} />
          ))}
        </Suspense>
      </ViewMain>
      {children}
    </ViewGrid>
  )
}
