import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { PersonHeader } from '@/components/t-board/routes/task-headers'
import { TasksView } from '@/components/t-board/routes/tasks-section'
import { ViewGrid } from '@/components/t-board/view-frame'

import { actors, workspaceTasks } from '../../workspace'

export const generateMetadata = async ({ params }: LayoutProps<'/persone/[handle]'>): Promise<Metadata> => {
  const { handle } = await params
  return { title: `Task di @${handle} — T-Board` }
}

export default function PersonLayout({ params, children }: LayoutProps<'/persone/[handle]'>) {
  const actor = params.then(async ({ handle }) => {
    void workspaceTasks('')
    const everyone = await actors()
    return everyone.find((one) => one.handle === decodeURIComponent(handle)) ?? notFound()
  })
  return (
    <ViewGrid header={<PersonHeader actor={actor} />}>
      <TasksView mode={actor.then((found) => ({ kind: 'person', actor: found }))} />
      {children}
    </ViewGrid>
  )
}
