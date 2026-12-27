import { ArrowRight, Bot } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { cache, Suspense } from 'react'

import { Skeleton, SkeletonStatus } from '@/components/skeleton'
import { Invitations, Participants, SpaceState } from '@/components/spaces/access'
import { ArchivedChannels, PrivateChannels } from '@/components/spaces/channels'
import { InternalAgents } from '@/components/spaces/internal-agents'
import { SPACE_PAGE } from '@/components/spaces/layouts'
import { OpenWork } from '@/components/spaces/open-work'
import { ParticipantsSkeleton } from '@/components/spaces/skeletons'
import { PageHeader } from '@/components/t-board/panel-header'
import { ViewGrid, ViewMain } from '@/components/t-board/view-frame'
import { link, Panel, subheading } from '@/components/ui/panel'
import { channelsForManager } from '@/lib/channels/manage'
import { isOpen } from '@/lib/spaces/access'
import { isShared } from '@/lib/spaces/identity'
import type { Space } from '@/lib/spaces/model'
import { agentSettingsPath } from '@/lib/spaces/routes'

import { managedSpace } from '../../workspace'

export const metadata: Metadata = { title: 'Accessi — T-Board' }

const managedWork = cache(async (slug: string) => {
  const session = await managedSpace(slug)
  return isOpen(session.space) ? await channelsForManager(session) : { closed: [], archived: [], work: [] }
})

export default function AccessPage({ params }: { params: Promise<{ space: string }> }) {
  return (
    <ViewGrid header={<PageHeader page="accessi" />}>
      <ViewMain>
        <div className="scroll-pane">
          <div className={SPACE_PAGE}>
            <Suspense
              fallback={
                <SkeletonStatus label="Caricamento degli accessi…" className="space-y-5">
                  <Skeleton className="h-36 rounded-2xl" />
                  <ParticipantsSkeleton />
                </SkeletonStatus>
              }
            >
              {params.then(({ space }) => (
                <Access slug={space} />
              ))}
            </Suspense>
          </div>
        </div>
      </ViewMain>
    </ViewGrid>
  )
}

const Access = async ({ slug }: { slug: string }) => {
  const { space } = await managedSpace(slug)
  return (
    <>
      {isShared(space) && (
        <Suspense fallback={<Skeleton className="h-36 rounded-2xl" />}>
          <State slug={slug} />
        </Suspense>
      )}
      <Purpose space={space} />
      <Suspense
        fallback={
          <SkeletonStatus label="Caricamento dei partecipanti…">
            <ParticipantsSkeleton />
          </SkeletonStatus>
        }
      >
        <Participants space={space} />
      </Suspense>
      <Suspense
        fallback={
          <SkeletonStatus label="Caricamento degli agenti interni…">
            <Skeleton className="h-96 rounded-2xl" />
          </SkeletonStatus>
        }
      >
        <InternalAgents space={space} />
      </Suspense>
      <Suspense fallback={null}>
        <Work slug={slug} />
      </Suspense>
      <Suspense
        fallback={
          <SkeletonStatus label="Caricamento degli inviti…">
            <Skeleton className="h-64 rounded-2xl" />
          </SkeletonStatus>
        }
      >
        <Invitations space={space} />
      </Suspense>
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
    </>
  )
}

const State = async ({ slug }: { slug: string }) => {
  const [{ space }, { work }] = await Promise.all([managedSpace(slug), managedWork(slug)])
  return <SpaceState key={space.status} space={space} openTasks={work.reduce((sum, { tasks }) => sum + tasks.length, 0)} />
}

const Purpose = ({ space }: { space: Space }) => (
  <Panel className="space-y-3 p-5 sm:p-6">
    <h2 className={subheading}>Scopo</h2>
    <p className="text-[15px] leading-relaxed wrap-anywhere">{space.purpose}</p>
    {space.example && (
      <details>
        <summary className="text-secondary-foreground min-h-8 cursor-pointer text-sm font-medium">Primo messaggio suggerito</summary>
        <p className="bg-sidebar rounded-xl p-3 text-sm leading-relaxed">{space.example}</p>
      </details>
    )}
    {(space.status === 'active' || space.status === 'draft') && (
      <Link className={link} href={agentSettingsPath(space.path)}>
        <Bot size={17} />
        Collega un agente del team <ArrowRight size={15} />
      </Link>
    )}
  </Panel>
)

const Work = async ({ slug }: { slug: string }) => {
  const [{ space, member }, { work }] = await Promise.all([managedSpace(slug), managedWork(slug)])
  return <OpenWork space={space} viewer={member.handle} work={work} />
}

const Channels = async ({ slug }: { slug: string }) => {
  const [{ space, member }, { closed, archived }] = await Promise.all([managedSpace(slug), managedWork(slug)])
  return (
    <>
      <PrivateChannels space={space} viewer={member.handle} channels={closed} />
      <ArchivedChannels space={space} channels={archived} />
    </>
  )
}
