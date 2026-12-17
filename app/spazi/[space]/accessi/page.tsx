import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { ArrowRight, Bot, Eye } from 'lucide-react'
import { Fresh } from '@/components/fresh'
import { Skeleton, SkeletonStatus } from '@/components/skeleton'
import { Invitations, Lifecycle, OpenWork, Participants } from '@/components/spaces/access'
import { AccessLayout } from '@/components/spaces/layouts'
import { heading, link, Panel, subheading } from '@/components/spaces/panel'
import { AccessSkeleton, ParticipantsSkeleton } from '@/components/spaces/skeletons'
import { requireOnboardedUser } from '@/lib/session'
import { spaceState, spaceTitle } from '@/lib/spaces/model'
import { agentSettingsPath, spacePath } from '@/lib/spaces/routes'
import { spaceOf } from '../space'

export const metadata = { title: 'Accessi allo spazio — T-Board' }

interface AccessProps {
  params: Promise<{ space: string }>
}

export default function AccessPage({ params }: AccessProps) {
  return (
    <Fresh>
      <Suspense fallback={<AccessSkeleton />}>
        <Access params={params} />
      </Suspense>
    </Fresh>
  )
}

async function Access({ params }: AccessProps) {
  const me = await requireOnboardedUser()
  const { space: path } = await params
  const space = await spaceOf(me.userId, path)
  if (!space?.manager) notFound()
  const active = space.status === 'active'
  return (
    <>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="mb-1 text-sm font-semibold text-primary">{spaceState[space.status]}</p>
          <h1 className={heading}>{spaceTitle(space)}</h1>
        </div>
        {active && (
          <Link className="button" href={spacePath(path, { preview: true })}>
            <Eye />
            Vedi come il cliente
          </Link>
        )}
      </div>
      <AccessLayout
        aside={
          <>
            {!active && <Lifecycle key={space.status} space={space} />}
            <Suspense
              fallback={
                <SkeletonStatus label="Caricamento degli inviti…">
                  <Skeleton className="h-64 rounded-2xl" />
                </SkeletonStatus>
              }
            >
              <Invitations space={space} />
              {active && <Lifecycle key={space.status} space={space} />}
            </Suspense>
          </>
        }
      >
        <Panel className="space-y-3 p-5 sm:p-6">
          <h2 className={subheading}>Richieste</h2>
          <p className="text-[15px] leading-relaxed">{space.purpose}</p>
          <details>
            <summary className="min-h-8 cursor-pointer text-sm font-medium text-secondary-foreground">Primo messaggio suggerito</summary>
            <p className="rounded-xl bg-sidebar p-3 text-sm leading-relaxed">{space.example}</p>
          </details>
          {(active || space.status === 'draft') && (
            <Link className={link} href={agentSettingsPath(path)}>
              <Bot size={17} />
              Collega un agente del team <ArrowRight size={15} />
            </Link>
          )}
        </Panel>
        <Suspense
          fallback={
            <SkeletonStatus label="Caricamento dei partecipanti…">
              <ParticipantsSkeleton />
            </SkeletonStatus>
          }
        >
          <Participants space={space} />
        </Suspense>
        {active && (
          <Suspense
            fallback={
              <SkeletonStatus label="Caricamento degli incarichi aperti…">
                <Skeleton className="h-28 rounded-2xl" />
              </SkeletonStatus>
            }
          >
            <OpenWork me={me} space={space} />
          </Suspense>
        )}
      </AccessLayout>
    </>
  )
}
