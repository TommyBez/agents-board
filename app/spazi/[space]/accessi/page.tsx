import { ArrowRight, Bot, Eye } from 'lucide-react'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { cache, Suspense } from 'react'

import { Skeleton, SkeletonStatus } from '@/components/skeleton'
import { Invitations, Lifecycle, OpenWork, Participants, UnassignedTasks } from '@/components/spaces/access'
import { ArchivedChannels, PrivateChannels } from '@/components/spaces/channels'
import { AccessLayout } from '@/components/spaces/layouts'
import { ParticipantsSkeleton } from '@/components/spaces/skeletons'
import { heading, link, Panel, subheading } from '@/components/ui/panel'
import { channelsForManager } from '@/lib/channels/manage'
import { requireOnboardedUser } from '@/lib/session'
import type { SessionMember } from '@/lib/session'
import { isShared } from '@/lib/spaces/identity'
import { spaceState, spaceTitle } from '@/lib/spaces/model'
import type { Space } from '@/lib/spaces/model'
import { agentSettingsPath, spacePath } from '@/lib/spaces/routes'
import { sessionIn } from '@/lib/spaces/session'

import { spaceOf } from '../space'

export const metadata = { title: 'Accessi allo spazio — T-Board' }

type Params = Promise<{ space: string }>

const managedSpace = cache(async (path: string) => {
  const me = await requireOnboardedUser()
  const space = await spaceOf(me.userId, path)
  if (space?.manager !== true) {
    notFound()
  }
  return { me, space }
})

const managed = async (params: Params) => {
  const { space } = await params
  return await managedSpace(space)
}

export default function AccessPage({ params }: { params: Params }) {
  return (
    <>
      <Suspense
        fallback={
          <SkeletonStatus label="Caricamento degli accessi…" className="mb-6 space-y-3">
            <Skeleton className="w-16" />
            <Skeleton className="h-8 w-52" />
          </SkeletonStatus>
        }
      >
        <AccessHeader params={params} />
      </Suspense>
      <AccessLayout
        aside={
          <>
            <Suspense fallback={null}>
              <SpaceLifecycle params={params} active={false} />
            </Suspense>
            <Suspense
              fallback={
                <SkeletonStatus label="Caricamento degli inviti…">
                  <Skeleton className="h-64 rounded-2xl" />
                </SkeletonStatus>
              }
            >
              <SpaceInvitations params={params} />
            </Suspense>
            <Suspense fallback={null}>
              <SpaceLifecycle params={params} active />
            </Suspense>
          </>
        }
      >
        <Panel className="space-y-3 p-5 sm:p-6">
          <h2 className={subheading}>Scopo</h2>
          <Suspense
            fallback={
              <SkeletonStatus label="Caricamento della descrizione…" className="space-y-2.5">
                <Skeleton className="w-11/12" />
                <Skeleton className="w-2/3" />
              </SkeletonStatus>
            }
          >
            <Purpose params={params} />
          </Suspense>
        </Panel>
        <Suspense
          fallback={
            <SkeletonStatus label="Caricamento dei partecipanti…">
              <ParticipantsSkeleton />
            </SkeletonStatus>
          }
        >
          <SpaceParticipants params={params} />
        </Suspense>
        <Suspense fallback={null}>
          <SpaceChannels params={params} />
        </Suspense>
        <Suspense fallback={null}>
          <SpaceOpenWork params={params} />
        </Suspense>
      </AccessLayout>
    </>
  )
}

const AccessHeader = async ({ params }: { params: Params }) => {
  const { space } = await managed(params)
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <div>
        <p className="text-primary mb-1 text-sm font-semibold">{spaceState[space.status]}</p>
        <h1 className={heading}>{spaceTitle(space)}</h1>
      </div>
      {isShared(space) && space.status === 'active' && (
        <Link className="button" href={spacePath(space.path, { preview: true })}>
          <Eye />
          Vedi come il cliente
        </Link>
      )}
    </div>
  )
}

const SpaceLifecycle = async ({ params, active }: { params: Params; active: boolean }) => {
  const { space } = await managed(params)
  return isShared(space) && (space.status === 'active') === active && <Lifecycle key={space.status} space={space} />
}

const SpaceInvitations = async ({ params }: { params: Params }) => {
  const { space } = await managed(params)
  return <Invitations space={space} />
}

const Purpose = async ({ params }: { params: Params }) => {
  const { space } = await managed(params)
  return (
    <>
      <p className="text-[15px] leading-relaxed">{space.purpose}</p>
      {isShared(space) && (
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
    </>
  )
}

const SpaceParticipants = async ({ params }: { params: Params }) => {
  const { space } = await managed(params)
  return <Participants space={space} />
}

const SpaceOpenWork = async ({ params }: { params: Params }) => {
  const { me, space } = await managed(params)
  if (space.status !== 'active') {
    return null
  }
  return (
    <Suspense
      fallback={
        <SkeletonStatus label="Caricamento del lavoro aperto…">
          <Skeleton className="h-28 rounded-2xl" />
        </SkeletonStatus>
      }
    >
      {isShared(space) ? <OpenWork me={me} space={space} /> : <UnassignedTasks me={me} space={space} />}
    </Suspense>
  )
}

const SpaceChannels = async ({ params }: { params: Params }) => {
  const { me, space } = await managed(params)
  if (space.status !== 'active') {
    return null
  }
  return (
    <Suspense
      fallback={
        <SkeletonStatus label="Caricamento dei canali…" className="space-y-5">
          <Skeleton className="h-64 rounded-2xl" />
          <Skeleton className="h-28 rounded-2xl" />
        </SkeletonStatus>
      }
    >
      <ChannelPanels me={me} space={space} />
    </Suspense>
  )
}

const ChannelPanels = async ({ me, space }: { me: SessionMember; space: Space }) => {
  const { closed, archived } = await channelsForManager(await sessionIn(me, space))
  return (
    <>
      <PrivateChannels space={space} viewer={me.handle} channels={closed} />
      <ArchivedChannels space={space} channels={archived} />
    </>
  )
}
