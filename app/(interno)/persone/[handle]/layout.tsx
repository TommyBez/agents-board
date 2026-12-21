import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import type { ReactNode } from 'react'

import { PersonHeader } from '@/components/t-board/routes/task-headers'
import { TasksSection } from '@/components/t-board/routes/tasks-section'
import { TaskBoardSkeleton } from '@/components/t-board/skeletons'
import { ViewGrid, ViewMain } from '@/components/t-board/view-frame'

import { actors, decodedParam, workspaceTasks } from '../../workspace'

interface PersonLayoutProps {
  params: Promise<{ handle: string }>
  children: ReactNode
}

export const generateMetadata = async ({ params }: Pick<PersonLayoutProps, 'params'>): Promise<Metadata> => {
  const { handle } = await params
  return { title: `Task di @${handle} — T-Board` }
}

const PersonBoard = async ({ handle }: { handle: string }) => {
  void workspaceTasks('')
  const people = await actors()
  const actor = people.find((item) => item.handle === handle)
  if (!actor) {
    notFound()
  }
  return <TasksSection mode={{ kind: 'person', actor }} />
}

export default function PersonLayout({ params, children }: PersonLayoutProps) {
  const handle = params.then((value) => decodedParam(value.handle))
  return (
    <ViewGrid header={<PersonHeader handle={handle} />}>
      <ViewMain>
        <Suspense fallback={<TaskBoardSkeleton />}>
          {handle.then((value) => (
            <PersonBoard handle={value} />
          ))}
        </Suspense>
      </ViewMain>
      {children}
    </ViewGrid>
  )
}
