import type { Metadata } from 'next'

import { TasksHeader } from '@/components/t-board/routes/task-headers'
import { TasksView } from '@/components/t-board/routes/tasks-section'
import { ViewGrid } from '@/components/t-board/view-frame'

export const metadata: Metadata = { title: 'Progetti — T-Board' }

export default function ProjectsLayout({ children }: LayoutProps<'/progetti'>) {
  return (
    <ViewGrid header={<TasksHeader page="progetti" />}>
      <TasksView mode={{ kind: 'all' }} />
      {children}
    </ViewGrid>
  )
}
