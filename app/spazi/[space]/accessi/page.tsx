import { ArrowRight, Bot, Eye } from 'lucide-react'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'

import { Skeleton, SkeletonStatus } from '@/components/skeleton'
import { Invitations, Lifecycle, OpenWork, Participants } from '@/components/spaces/access'
import { heading, link, Panel, subheading } from '@/components/spaces/layouts'
import { ParticipantsSkeleton } from '@/components/spaces/skeletons'
import { ButtonLink } from '@/components/ui/button'
import { requireOnboardedUser } from '@/lib/session'
import { spaceState, spaceTitle } from '@/lib/spaces/model'
import { agentSettingsPath, spacePath } from '@/lib/spaces/routes'

import { spaceOf } from '../space'

export const metadata = { title: 'Accessi allo spazio — T-Board' }

export default function AccessPage({ params }: PageProps<'/spazi/[space]/accessi'>) {
  const managed = params.then(async ({ space: path }) => {
    const me = await requireOnboardedUser()
    const space = await spaceOf(me.userId, path)
    if (space?.manager !== true) {
      notFound()
    }
    return { me, space, active: space.status === 'active' }
  })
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
        {managed.then(({ space, active }) => (
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-primary mb-1 text-sm font-semibold">{spaceState[space.status]}</p>
              <h1 className={heading}>{spaceTitle(space)}</h1>
            </div>
            {active && <ButtonLink icon={Eye} label="Vedi come il cliente" href={spacePath(space.path, { preview: true })} />}
          </div>
        ))}
      </Suspense>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.65fr)_minmax(320px,1fr)]">
        <div className="space-y-5">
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
              {managed.then(({ space, active }) => (
                <>
                  <p className="text-[15px] leading-relaxed">{space.purpose}</p>
                  <details>
                    <summary className="text-secondary-foreground min-h-8 cursor-pointer text-sm font-medium">
                      Primo messaggio suggerito
                    </summary>
                    <p className="bg-sidebar rounded-xl p-3 text-sm leading-relaxed">{space.example}</p>
                  </details>
                  {(active || space.status === 'draft') && (
                    <Link className={link} href={agentSettingsPath(space.path)}>
                      <Bot size={17} />
                      Collega un agente del team <ArrowRight size={15} />
                    </Link>
                  )}
                </>
              ))}
            </Suspense>
          </Panel>
          <Suspense fallback={<ParticipantsSkeleton />}>
            {managed.then(({ space }) => (
              <Participants space={space} />
            ))}
          </Suspense>
          <Suspense fallback={null}>
            {managed.then(
              ({ me, space, active }) =>
                active && (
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
            )}
          </Suspense>
        </div>
        <aside className="min-w-0 space-y-5">
          <Suspense fallback={null}>
            {managed.then(({ space, active }) => !active && <Lifecycle key={space.status} space={space} />)}
          </Suspense>
          <Suspense
            fallback={
              <SkeletonStatus label="Caricamento degli inviti…">
                <Skeleton className="h-64 rounded-2xl" />
              </SkeletonStatus>
            }
          >
            {managed.then(({ space }) => (
              <Invitations space={space} />
            ))}
          </Suspense>
          <Suspense fallback={null}>
            {managed.then(({ space, active }) => active && <Lifecycle key={space.status} space={space} />)}
          </Suspense>
        </aside>
      </div>
    </>
  )
}
