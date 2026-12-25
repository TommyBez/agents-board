import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { ProjectHeader } from '@/components/t-board/routes/task-headers'
import { TasksView } from '@/components/t-board/routes/tasks-section'
import { ViewGrid } from '@/components/t-board/view-frame'
import { validProject } from '@/lib/tasks/labels'

import { decodedParam } from '../../workspace'

export const generateMetadata = async ({ params }: LayoutProps<'/progetti/[project]'>): Promise<Metadata> => {
  const { project } = await params
  return { title: `${project} — T-Board` }
}

export default function ProjectLayout({ params, children }: LayoutProps<'/progetti/[project]'>) {
  const project = params.then((value) => {
    const name = decodedParam(value.project)
    return validProject(name) ? name : notFound()
  })
  return (
    <ViewGrid header={<ProjectHeader project={project} />}>
      <TasksView mode={project.then((name) => ({ kind: 'project', project: name }))} />
      {children}
    </ViewGrid>
  )
}
