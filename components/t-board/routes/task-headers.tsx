import 'server-only'
import { ChevronLeft, Plus } from 'lucide-react'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'

import { actors, directory, viewerActor } from '@/app/(interno)/workspace'
import { Skeleton } from '@/components/skeleton'
import { Avatar } from '@/components/ui/avatar'
import { boardDeployment } from '@/lib/board/connection'
import { HOME_CHANNEL } from '@/lib/channels/policy'
import { personPath, projectPath, PROJECTS_PATH, WORK_PATH } from '@/lib/channels/routes'
import { viaPerson } from '@/lib/mentions'
import { INTERNAL } from '@/lib/spaces/identity'

import { PAGES } from '../destinations'
import { PanelHeader } from '../panel-header'
import { NewTaskButton } from '../task-composer'
import { CopyLinkButton, WriteButton } from '../task-header-actions'

const NEW_TASK = { className: 'button primary max-sm:px-2.5', 'aria-label': 'Nuovo task', title: 'Nuovo task' }

export const WorkHeader = () => (
  <PanelHeader {...PAGES.lavoro}>
    <div className="ml-auto flex shrink-0 items-center gap-2">
      <NewTaskButton
        {...NEW_TASK}
        seed={viewerActor().then((viewer) => ({ channel: HOME_CHANNEL, assignee: viewer.handle }))}
        directory={directory()}
        base={WORK_PATH}
      >
        <Plus />
        Nuovo task
      </NewTaskButton>
    </div>
  </PanelHeader>
)

export const ProjectsHeader = () => (
  <PanelHeader {...PAGES.progetti}>
    <div className="ml-auto flex shrink-0 items-center gap-2">
      <NewTaskButton {...NEW_TASK} seed={{ channel: HOME_CHANNEL }} directory={directory()} base={PROJECTS_PATH}>
        <Plus />
        Nuovo task
      </NewTaskButton>
    </div>
  </PanelHeader>
)

const BackLink = () => (
  <Link className="icon-btn" href={PROJECTS_PATH} aria-label="Tutti i progetti">
    <ChevronLeft />
  </Link>
)

const ACTIONS_SKELETON = <Skeleton className="h-9 w-10 rounded-lg sm:w-28" />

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
    <div className="ml-auto flex shrink-0 items-center gap-2">
      <Suspense fallback={ACTIONS_SKELETON}>
        {project.then((name) => (
          <>
            <CopyLinkButton href={projectPath(INTERNAL, name)} label="Copia link al progetto" />
            <NewTaskButton
              {...NEW_TASK}
              seed={{ channel: HOME_CHANNEL, project: name }}
              directory={directory()}
              base={projectPath(INTERNAL, name)}
            >
              <Plus />
              <span className="hidden sm:inline">Nuovo task</span>
            </NewTaskButton>
          </>
        ))}
      </Suspense>
    </div>
  </PanelHeader>
)

export const PersonHeader = ({ handle }: { handle: Promise<string> }) => {
  const actor = handle.then(async (value) => {
    const known = await actors()
    const found = known.find((item) => item.handle === value)
    if (!found) {
      notFound()
    }
    return found
  })
  return (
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
      <div className="ml-auto flex shrink-0 items-center gap-2">
        <Suspense fallback={ACTIONS_SKELETON}>
          {Promise.all([actor, viewerActor()]).then(([found, viewer]) => (
            <>
              {found.handle !== viewer.handle && (
                <WriteButton
                  actor={found}
                  directory={directory()}
                  scheduledFiles={boardDeployment().scheduledFiles}
                  base={personPath(found.handle)}
                />
              )}
              <NewTaskButton
                {...NEW_TASK}
                seed={{ channel: HOME_CHANNEL, assignee: found.canWrite ? found.handle : undefined }}
                directory={directory()}
                base={personPath(found.handle)}
              >
                <Plus />
                <span className="hidden sm:inline">Nuovo task</span>
              </NewTaskButton>
            </>
          ))}
        </Suspense>
      </div>
    </PanelHeader>
  )
}
