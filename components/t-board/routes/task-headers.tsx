import 'server-only'
import { ChevronLeft, Plus } from 'lucide-react'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'

import { actors, directory, viewerActor } from '@/app/spazi/[space]/workspace'
import { Skeleton } from '@/components/skeleton'
import { Avatar } from '@/components/ui/avatar'
import { boardDeployment } from '@/lib/board/connection'
import { HOME_CHANNEL } from '@/lib/channels/policy'
import { viaPerson } from '@/lib/mentions'
import { peoplePath, personPath, projectPath, projectsPath, workPath } from '@/lib/spaces/routes'

import { PAGES } from '../destinations'
import { PanelHeader } from '../panel-header'
import { NewTaskButton } from '../task-composer'
import { CopyLinkButton, WriteButton } from '../task-header-actions'
import { OutsidePreview } from './outside-preview'

const NEW_TASK = { className: 'button primary max-sm:px-2.5', 'aria-label': 'Nuovo task', title: 'Nuovo task' }

interface HeaderProps {
  space: Promise<string>
}

const ACTIONS_SKELETON = <Skeleton className="h-9 w-10 rounded-lg sm:w-28" />

export const WorkHeader = ({ space }: HeaderProps) => {
  const seed = space.then(viewerActor).then((viewer) => ({ channel: HOME_CHANNEL, assignee: viewer.handle }))
  return (
    <PanelHeader {...PAGES.lavoro}>
      <div className="ml-auto flex shrink-0 items-center gap-2">
        <Suspense fallback={ACTIONS_SKELETON}>
          {space.then((slug) => (
            <NewTaskButton {...NEW_TASK} seed={seed} directory={directory(slug)} base={workPath(slug)}>
              <Plus />
              Nuovo task
            </NewTaskButton>
          ))}
        </Suspense>
      </div>
    </PanelHeader>
  )
}

export const ProjectsHeader = ({ space }: HeaderProps) => (
  <PanelHeader {...PAGES.progetti}>
    <div className="ml-auto flex shrink-0 items-center gap-2">
      <Suspense fallback={ACTIONS_SKELETON}>
        {space.then((slug) => (
          <OutsidePreview space={slug}>
            <NewTaskButton
              {...NEW_TASK}
              seed={{ channel: HOME_CHANNEL, showProject: true }}
              directory={directory(slug)}
              base={projectsPath(slug)}
            >
              <Plus />
              Nuovo task
            </NewTaskButton>
          </OutsidePreview>
        ))}
      </Suspense>
    </div>
  </PanelHeader>
)

interface BackLinkProps extends HeaderProps {
  to: (space: string) => string
  label: string
}

const BackLink = ({ space, to, label }: BackLinkProps) => (
  <Suspense
    fallback={
      <span className="icon-btn" aria-hidden>
        <ChevronLeft />
      </span>
    }
  >
    {space.then((slug) => (
      <Link className="icon-btn" href={to(slug)} aria-label={label}>
        <ChevronLeft />
      </Link>
    ))}
  </Suspense>
)

export const ProjectHeader = ({ project }: { project: Promise<{ space: string; name: string }> }) => (
  <PanelHeader
    {...PAGES.progetti}
    lead={<BackLink space={project.then(({ space }) => space)} to={projectsPath} label="Tutti i progetti" />}
    title={
      <Suspense fallback={<Skeleton className="h-5 w-36" />}>
        <span className="truncate">{project.then(({ name }) => name)}</span>
      </Suspense>
    }
  >
    <div className="ml-auto flex shrink-0 items-center gap-2">
      <Suspense fallback={ACTIONS_SKELETON}>
        {project.then(({ space, name }) => (
          <>
            <CopyLinkButton href={projectPath(space, name)} label="Copia link al progetto" />
            <OutsidePreview space={space}>
              <NewTaskButton
                {...NEW_TASK}
                seed={{ channel: HOME_CHANNEL, project: name }}
                directory={directory(space)}
                base={projectPath(space, name)}
              >
                <Plus />
                <span className="hidden sm:inline">Nuovo task</span>
              </NewTaskButton>
            </OutsidePreview>
          </>
        ))}
      </Suspense>
    </div>
  </PanelHeader>
)

export const PersonHeader = ({ person }: { person: Promise<{ space: string; handle: string }> }) => {
  const space = person.then((value) => value.space)
  const actor = person.then(async ({ space: slug, handle }) => {
    const known = await actors(slug)
    const found = known.find((item) => item.handle === handle)
    if (!found) {
      notFound()
    }
    return found
  })
  return (
    <PanelHeader
      {...PAGES.persone}
      lead={
        <>
          <BackLink space={space} to={peoplePath} label={PAGES.persone.title} />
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
          {Promise.all([space, actor, space.then(viewerActor)]).then(([slug, found, viewer]) => (
            <OutsidePreview space={slug}>
              {found.handle !== viewer.handle && (
                <WriteButton
                  actor={found}
                  directory={directory(slug)}
                  scheduledFiles={boardDeployment().scheduledFiles}
                  base={personPath(slug, found.handle)}
                />
              )}
              <NewTaskButton
                {...NEW_TASK}
                seed={{ channel: HOME_CHANNEL, assignee: found.canWrite ? found.handle : undefined }}
                directory={directory(slug)}
                base={personPath(slug, found.handle)}
              >
                <Plus />
                <span className="hidden sm:inline">Nuovo task</span>
              </NewTaskButton>
            </OutsidePreview>
          ))}
        </Suspense>
      </div>
    </PanelHeader>
  )
}
