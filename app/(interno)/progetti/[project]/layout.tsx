import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Suspense, type ReactNode } from 'react'
import { ProjectHeader } from '@/components/t-board/routes/task-headers'
import { TasksSection } from '@/components/t-board/routes/tasks-section'
import { TaskBoardSkeleton } from '@/components/t-board/skeletons'
import { ViewGrid, ViewMain } from '@/components/t-board/view-frame'
import { validProject } from '@/lib/tasks/labels'
import { decodedParam } from '../../workspace'

interface ProjectLayoutProps {
  params: Promise<{ project: string }>
  children: ReactNode
}

function projectName(param: string) {
  const project = decodedParam(param)
  if (!validProject(project)) notFound()
  return project
}

export async function generateMetadata({ params }: Pick<ProjectLayoutProps, 'params'>): Promise<Metadata> {
  return { title: `${projectName((await params).project)} — T-Board` }
}

export default function ProjectLayout({ params, children }: ProjectLayoutProps) {
  const project = params.then((value) => projectName(value.project))
  return (
    <ViewGrid header={<ProjectHeader project={project} />}>
      <ViewMain>
        <Suspense fallback={<TaskBoardSkeleton />}>
          {project.then((name) => (
            <TasksSection mode={{ kind: 'project', project: name }} />
          ))}
        </Suspense>
      </ViewMain>
      {children}
    </ViewGrid>
  )
}
