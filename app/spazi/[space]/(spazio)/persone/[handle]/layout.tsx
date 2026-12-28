import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import type { ReactNode } from 'react'

import { PersonHeader } from '@/components/t-board/routes/task-headers'
import { TasksSection } from '@/components/t-board/routes/tasks-section'
import { TaskBoardSkeleton } from '@/components/t-board/skeletons'
import { ViewGrid, ViewMain } from '@/components/t-board/view-frame'

import { actors, decodedParam, workspaceTasks } from '../../../workspace'

interface PersonLayoutProps {
  params: Promise<{ space: string; handle: string }>
  children: ReactNode
}

export const generateMetadata = async ({ params }: Pick<PersonLayoutProps, 'params'>): Promise<Metadata> => {
  const { handle } = await params
  return { title: `Task di @${handle} — T-Board` }
}

const PersonBoard = async ({ space, handle }: { space: string; handle: string }) => {
  void workspaceTasks(space, '')
  const people = await actors(space)
  const actor = people.find((item) => item.handle === handle)
  if (!actor) {
    notFound()
  }
  return <TasksSection space={space} mode={{ kind: 'person', actor }} />
}

export default function PersonLayout({ params, children }: PersonLayoutProps) {
  const person = params.then(({ space, handle }) => ({ space, handle: decodedParam(handle) }))
  return (
    <ViewGrid header={<PersonHeader person={person} />}>
      <ViewMain>
        <Suspense fallback={<TaskBoardSkeleton />}>
          {person.then((value) => (
            <PersonBoard {...value} />
          ))}
        </Suspense>
      </ViewMain>
      {children}
    </ViewGrid>
  )
}
