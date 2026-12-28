import type { Metadata } from 'next'
import { cache, Suspense } from 'react'
import type { ReactNode } from 'react'

import { Skeleton, SkeletonStatus } from '@/components/skeleton'
import { ClientPreview, ConnectedAgents, Invitations, Participants, SpaceState } from '@/components/spaces/access'
import { ArchivedChannels, PrivateChannels } from '@/components/spaces/channels'
import { InternalAgents } from '@/components/spaces/internal-agents'
import { SPACE_PAGE } from '@/components/spaces/layouts'
import { OpenWork } from '@/components/spaces/open-work'
import { ParticipantsSkeleton } from '@/components/spaces/skeletons'
import { PageHeader } from '@/components/t-board/panel-header'
import { ViewGrid, ViewMain } from '@/components/t-board/view-frame'
import { channelsForManager } from '@/lib/channels/manage'
import { isOpen } from '@/lib/spaces/access'
import { isShared } from '@/lib/spaces/identity'
import { roster } from '@/lib/spaces/manage'
import { spaceTitle } from '@/lib/spaces/model'
import type { Space } from '@/lib/spaces/model'

import { managedSpace } from '../../workspace'

export const metadata: Metadata = { title: 'Accessi — T-Board' }

const managedWork = cache(async (slug: string) => {
  const session = await managedSpace(slug)
  return isOpen(session.space) ? await channelsForManager(session) : { closed: [], archived: [], work: [] }
})

const spaceRoster = cache(async (slug: string) => {
  const { space } = await managedSpace(slug)
  return await roster(space)
})

const AccessGroup = ({ id, title, children }: { id: string; title: string; children: ReactNode }) => (
  <div className="space-y-3">
    <h2 id={id} className="eyebrow px-1">
      {title}
    </h2>
    {children}
  </div>
)

export default function AccessPage({
  params,
  searchParams,
}: {
  params: Promise<{ space: string }>
  searchParams: Promise<{ invita?: string }>
}) {
  return (
    <ViewGrid header={<PageHeader page="accessi" />}>
      <ViewMain>
        <div className="scroll-pane">
          <div className={`${SPACE_PAGE} space-y-6`}>
            <Suspense
              fallback={
                <SkeletonStatus label="Caricamento degli accessi…" className="space-y-5">
                  <Skeleton className="h-24 rounded-2xl" />
                  <ParticipantsSkeleton />
                </SkeletonStatus>
              }
            >
              {params.then(({ space }) => (
                <Access slug={space} query={searchParams} />
              ))}
            </Suspense>
          </div>
        </div>
      </ViewMain>
    </ViewGrid>
  )
}

const Access = async ({ slug, query }: { slug: string; query: Promise<{ invita?: string }> }) => {
  const [{ space }, { invita }] = await Promise.all([managedSpace(slug), query])
  return (
    <>
      {isShared(space) && !isOpen(space) && (
        <Suspense fallback={<Skeleton className="h-36 rounded-2xl" />}>
          <AccessGroup id="gruppo-gestione" title="Gestione">
            <State slug={slug} />
          </AccessGroup>
        </Suspense>
      )}
      <Purpose space={space} />
      <AccessGroup id="gruppo-partecipanti" title="Partecipanti e inviti">
        <Suspense
          fallback={
            <SkeletonStatus label="Caricamento dei partecipanti…">
              <ParticipantsSkeleton />
            </SkeletonStatus>
          }
        >
          <People slug={slug} inviting={invita === '1'} />
        </Suspense>
        <Suspense
          fallback={
            <SkeletonStatus label="Caricamento degli inviti…">
              <Skeleton className="h-44 rounded-2xl" />
            </SkeletonStatus>
          }
        >
          <Invitations space={space} />
        </Suspense>
      </AccessGroup>
      <AccessGroup id="gruppo-agenti" title="Agenti">
        <Suspense fallback={null}>
          <Agents slug={slug} />
        </Suspense>
        <Suspense
          fallback={
            <SkeletonStatus label="Caricamento degli agenti interni…">
              <Skeleton className="h-32 rounded-2xl" />
            </SkeletonStatus>
          }
        >
          <InternalAgents space={space} />
        </Suspense>
      </AccessGroup>
      {isOpen(space) && (
        <Suspense
          fallback={
            <SkeletonStatus label="Caricamento dei canali…" className="space-y-5">
              <Skeleton className="h-64 rounded-2xl" />
              <Skeleton className="h-28 rounded-2xl" />
            </SkeletonStatus>
          }
        >
          <Channels slug={slug} />
        </Suspense>
      )}
      {isOpen(space) && (
        <Suspense fallback={null}>
          <Management slug={slug} />
        </Suspense>
      )}
    </>
  )
}

const Purpose = ({ space }: { space: Space }) => (
  <div className="flex flex-wrap items-center justify-between gap-3 px-1">
    <div className="min-w-0 flex-1 basis-52 space-y-0.5">
      <h2 className="font-semibold wrap-anywhere">{spaceTitle(space)}</h2>
      <p className="text-muted-foreground text-sm leading-relaxed wrap-anywhere">{space.purpose}</p>
    </div>
    {isShared(space) && isOpen(space) && <ClientPreview path={space.path} />}
  </div>
)

const People = async ({ slug, inviting }: { slug: string; inviting: boolean }) => {
  const [{ space }, { people }] = await Promise.all([managedSpace(slug), spaceRoster(slug)])
  return <Participants space={space} people={people} inviting={inviting} />
}

const Agents = async ({ slug }: { slug: string }) => {
  const [{ space }, { people, connections }] = await Promise.all([managedSpace(slug), spaceRoster(slug)])
  return <ConnectedAgents space={space} people={people} connections={connections} />
}

const State = async ({ slug }: { slug: string }) => {
  const [{ space }, { work }] = await Promise.all([managedSpace(slug), managedWork(slug)])
  return <SpaceState key={space.status} space={space} openTasks={work.reduce((sum, { tasks }) => sum + tasks.length, 0)} />
}

const Channels = async ({ slug }: { slug: string }) => {
  const [{ space, member }, { closed, archived }] = await Promise.all([managedSpace(slug), managedWork(slug)])
  if (!closed.length && !archived.length) {
    return null
  }
  return (
    <AccessGroup id="gruppo-canali" title="Canali">
      <PrivateChannels space={space} viewer={member.handle} channels={closed} />
      <ArchivedChannels space={space} channels={archived} />
    </AccessGroup>
  )
}

const Management = async ({ slug }: { slug: string }) => {
  const [{ space, member }, { work }] = await Promise.all([managedSpace(slug), managedWork(slug)])
  const showState = isShared(space)
  if (!work.length && !showState) {
    return null
  }
  return (
    <AccessGroup id="gruppo-gestione" title="Gestione">
      <OpenWork space={space} viewer={member.handle} work={work} />
      {showState && <SpaceState key={space.status} space={space} openTasks={work.reduce((sum, { tasks }) => sum + tasks.length, 0)} />}
    </AccessGroup>
  )
}
