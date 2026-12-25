import type { Metadata } from 'next'

import { TasksHeader } from '@/components/t-board/routes/task-headers'
import { TasksView } from '@/components/t-board/routes/tasks-section'
import { ViewGrid } from '@/components/t-board/view-frame'

import { viewerActor } from '../workspace'

export const metadata: Metadata = { title: 'Il mio lavoro — T-Board' }

export default function WorkLayout({ children }: LayoutProps<'/lavoro'>) {
  return (
    <ViewGrid header={<TasksHeader page="lavoro" seed={viewerActor().then(({ handle }) => ({ assignee: handle }))} />}>
      <TasksView mode={viewerActor().then((actor) => ({ kind: 'mine', actor }))} />
      {children}
    </ViewGrid>
  )
}
