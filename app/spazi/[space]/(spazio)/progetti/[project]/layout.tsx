import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import type { ReactNode } from 'react'

import { ProjectHeader } from '@/components/t-board/routes/task-headers'
import { TasksSection } from '@/components/t-board/routes/tasks-section'
import { TaskBoardSkeleton } from '@/components/t-board/skeletons'
import { ViewGrid, ViewMain } from '@/components/t-board/view-frame'
import { validProject } from '@/lib/tasks/labels'

import { decodedParam } from '../../../workspace'

interface ProjectLayoutProps {
  params: Promise<{ space: string; project: string }>
  children: ReactNode
}

export const generateMetadata = async ({ params }: Pick<ProjectLayoutProps, 'params'>): Promise<Metadata> => {
  const { project } = await params
  return { title: `${project} — T-Board` }
}

export default function ProjectLayout({ params, children }: ProjectLayoutProps) {
  const project = params.then((value) => {
    const name = decodedParam(value.project)
    if (!validProject(name)) {
      notFound()
    }
    return { space: value.space, name }
  })
  return (
    <ViewGrid header={<ProjectHeader project={project} />}>
      <ViewMain>
        <Suspense fallback={<TaskBoardSkeleton />}>
          {project.then(({ space, name }) => (
            <TasksSection space={space} mode={{ kind: 'project', project: name }} />
          ))}
        </Suspense>
      </ViewMain>
      {children}
    </ViewGrid>
  )
}
