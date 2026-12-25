import 'server-only'
import { ChevronLeft, Plus } from 'lucide-react'
import { Suspense } from 'react'
import type { ReactNode } from 'react'

import { viewerActor } from '@/app/(interno)/workspace'
import { Skeleton } from '@/components/skeleton'
import { Avatar } from '@/components/ui/avatar'
import { ButtonLink } from '@/components/ui/button'
import { projectPath, PROJECTS_PATH } from '@/lib/channels/routes'
import { viaPerson } from '@/lib/mentions'
import type { WorkspaceActor } from '@/lib/types'

import { PAGES } from '../destinations'
import { PanelHeader } from '../panel-header'
import { WriteButton } from '../people-dialog'
import { NewTaskButton } from '../task-composer'
import type { TaskSeed } from '../task-composer'
import { CopyLinkButton } from '../ui'

const NewTask = ({ seed, compact = false }: { seed?: TaskSeed | Promise<TaskSeed>; compact?: boolean }) => (
  <NewTaskButton seed={seed} className="button primary max-sm:px-2.5" aria-label="Nuovo task" title="Nuovo task">
    <Plus />
    {compact ? <span className="hidden sm:inline">Nuovo task</span> : 'Nuovo task'}
  </NewTaskButton>
)

const Actions = ({ children }: { children: ReactNode }) => <div className="ml-auto flex shrink-0 items-center gap-2">{children}</div>

const LateActions = ({ children }: { children: ReactNode }) => (
  <Actions>
    <Suspense fallback={<Skeleton className="h-9 w-10 rounded-lg sm:w-28" />}>{children}</Suspense>
  </Actions>
)

export const TasksHeader = ({ page, seed }: { page: keyof typeof PAGES; seed?: Promise<TaskSeed> }) => (
  <PanelHeader {...PAGES[page]}>
    <Actions>
      <NewTask seed={seed} />
    </Actions>
  </PanelHeader>
)

const BackLink = () => <ButtonLink icon={ChevronLeft} href={PROJECTS_PATH} aria-label="Tutti i progetti" />

export const ProjectHeader = ({ project }: { project: Promise<string> }) => (
  <PanelHeader
    {...PAGES.progetti}
    lead={<BackLink />}
    title={
      <Suspense fallback={<Skeleton className="h-5 w-36" />}>
        <span className="truncate">{project}</span>
      </Suspense>
    }
  >
    <LateActions>
      {project.then((name) => (
        <>
          <CopyLinkButton href={projectPath(name)} label="Copia link al progetto" />
          <NewTask seed={{ project: name }} compact />
        </>
      ))}
    </LateActions>
  </PanelHeader>
)

export const PersonHeader = ({ actor }: { actor: Promise<WorkspaceActor> }) => (
  <PanelHeader
    {...PAGES.progetti}
    lead={
      <>
        <BackLink />
        <Suspense fallback={<Skeleton className="size-6 shrink-0 rounded-full" />}>
          {actor.then((found) => (
            <Avatar {...found} size="sm" />
          ))}
        </Suspense>
      </>
    }
    title={
      <>
        <span className="max-sm:sr-only">Task di </span>
        <Suspense fallback={<Skeleton className="inline-block h-5 w-32 align-middle" />}>{actor.then((found) => found.name)}</Suspense>
      </>
    }
  >
    <Suspense fallback={null}>
      {actor.then((found) => found.via !== undefined && <span className="subtle hidden truncate sm:inline">{viaPerson(found.via)}</span>)}
    </Suspense>
    <LateActions>
      {Promise.all([actor, viewerActor()]).then(([found, viewer]) => (
        <>
          {found.handle !== viewer.handle && <WriteButton actor={found} />}
          <NewTask seed={{ assignee: found.canWrite === false ? undefined : found.handle }} compact />
        </>
      ))}
    </LateActions>
  </PanelHeader>
)
