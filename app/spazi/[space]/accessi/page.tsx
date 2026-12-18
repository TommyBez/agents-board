import Link from 'next/link'
import { notFound } from 'next/navigation'
import { cache, Suspense } from 'react'
import { ArrowRight, Bot, Eye } from 'lucide-react'
import { Skeleton, SkeletonStatus } from '@/components/skeleton'
import { Invitations, Lifecycle, OpenWork, Participants } from '@/components/spaces/access'
import { AccessLayout } from '@/components/spaces/layouts'
import { heading, link, Panel, subheading } from '@/components/spaces/panel'
import { ParticipantsSkeleton } from '@/components/spaces/skeletons'
import { requireOnboardedUser } from '@/lib/session'
import { spaceState, spaceTitle } from '@/lib/spaces/model'
import { agentSettingsPath, spacePath } from '@/lib/spaces/routes'
import { spaceOf } from '../space'

export const metadata = { title: 'Accessi allo spazio — T-Board' }

type Params = Promise<{ space: string }>

const managedSpace = cache(async (path: string) => {
  const me = await requireOnboardedUser()
  const space = await spaceOf(me.userId, path)
  if (!space?.manager) notFound()
  return { me, space }
})

async function managed(params: Params) {
  return managedSpace((await params).space)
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
          <h2 className={subheading}>Richieste</h2>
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
          <SpaceOpenWork params={params} />
        </Suspense>
      </AccessLayout>
    </>
  )
}

async function AccessHeader({ params }: { params: Params }) {
  const { space } = await managed(params)
  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <div>
        <p className="mb-1 text-sm font-semibold text-primary">{spaceState[space.status]}</p>
        <h1 className={heading}>{spaceTitle(space)}</h1>
      </div>
      {space.status === 'active' && (
        <Link className="button" href={spacePath(space.path, { preview: true })}>
          <Eye />
          Vedi come il cliente
        </Link>
      )}
    </div>
  )
}

async function SpaceLifecycle({ params, active }: { params: Params; active: boolean }) {
  const { space } = await managed(params)
  return (space.status === 'active') === active && <Lifecycle key={space.status} space={space} />
}

async function SpaceInvitations({ params }: { params: Params }) {
  const { space } = await managed(params)
  return <Invitations space={space} />
}

async function Purpose({ params }: { params: Params }) {
  const { space } = await managed(params)
  return (
    <>
      <p className="text-[15px] leading-relaxed">{space.purpose}</p>
      <details>
        <summary className="min-h-8 cursor-pointer text-sm font-medium text-secondary-foreground">Primo messaggio suggerito</summary>
        <p className="rounded-xl bg-sidebar p-3 text-sm leading-relaxed">{space.example}</p>
      </details>
      {(space.status === 'active' || space.status === 'draft') && (
        <Link className={link} href={agentSettingsPath(space.path)}>
          <Bot size={17} />
          Collega un agente del team <ArrowRight size={15} />
        </Link>
      )}
    </>
  )
}

async function SpaceParticipants({ params }: { params: Params }) {
  const { space } = await managed(params)
  return <Participants space={space} />
}

async function SpaceOpenWork({ params }: { params: Params }) {
  const { me, space } = await managed(params)
  if (space.status !== 'active') return null
  return (
    <Suspense
      fallback={
        <SkeletonStatus label="Caricamento degli incarichi aperti…">
          <Skeleton className="h-28 rounded-2xl" />
        </SkeletonStatus>
      }
    >
      <OpenWork me={me} space={space} />
    </Suspense>
  )
}
