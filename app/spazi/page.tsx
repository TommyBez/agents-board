import { ChevronRight, CirclePlus, LockKeyhole } from 'lucide-react'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'

import { AuthCard } from '@/components/account/form-ui'
import { SignOutButton } from '@/components/account/sign-out-button'
import { SkeletonStatus } from '@/components/skeleton'
import { ConfirmInvitation, confirmationTitle } from '@/components/spaces/confirm-invitation'
import { Frame } from '@/components/spaces/frame'
import { FrameHeader } from '@/components/spaces/header'
import { SPACE_ROW } from '@/components/spaces/layouts'
import { body, heading, Panel, subheading } from '@/components/spaces/panel'
import { Empty, Rows } from '@/components/spaces/rows'
import { RequestRowsSkeleton, SpacesSkeleton } from '@/components/spaces/skeletons'
import { SpaceDraftForm } from '@/components/spaces/space-draft-form'
import { nextStep } from '@/lib/accounts/entry'
import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import { spaceEntry } from '@/lib/channels/routes'
import { db } from '@/lib/db'
import { getSessionUser } from '@/lib/session'
import type { SessionMember } from '@/lib/session'
import { reachableSpaces } from '@/lib/spaces/access'
import { teamOverview } from '@/lib/spaces/feed'
import { isShared } from '@/lib/spaces/identity'
import { pendingInvitations } from '@/lib/spaces/invitations'
import type { Invitation } from '@/lib/spaces/invitations'
import { spaceState, spaceTitle } from '@/lib/spaces/model'
import type { Space } from '@/lib/spaces/model'
import { createsSpace } from '@/lib/spaces/routes'
import { cn } from '@/lib/utils'

export const metadata = { title: 'Spazi — T-Board' }

const NO_SPACES = 'Non hai spazi attivi'
const ASK_FOR_ACCESS = 'Apri l’invito ricevuto per email o contatta il gestore.'

const Invitations = ({ pending }: { pending: Invitation[] }) => (
  <ul className="divide-y">
    {pending.map((invitation) => {
      const titleId = `invito-${invitation.id}`
      return (
        <li key={invitation.id} className="space-y-3 py-5 first:pt-0 last:pb-0">
          <h3 id={titleId} className="text-[17px] leading-snug font-semibold tracking-[-.02em] wrap-anywhere">
            {confirmationTitle(invitation)}
          </h3>
          <ConfirmInvitation invitation={invitation} titleId={titleId} />
        </li>
      )
    })}
  </ul>
)

const NewSpace = ({ owner, open }: { owner: string; open: boolean }) => (
  <details className="group rounded-2xl border bg-white open:shadow-sm" open={open}>
    <summary className="text-primary flex min-h-14 list-none items-center gap-2 px-5 text-[15px] font-semibold">
      <CirclePlus aria-hidden size={19} /> Nuovo spazio <ChevronRight className="ml-auto group-open:rotate-90" size={16} aria-hidden />
    </summary>
    <div className="px-5 pb-5">
      <SpaceDraftForm owner={owner} focused={open} />
    </div>
  </details>
)

const sharingLabel = ({ status, manager }: Space): string => {
  if (status !== 'active') {
    return spaceState[status]
  }
  return manager ? 'Condiviso · Gestore' : 'Condiviso'
}

const Overview = async ({ me, spaces }: { me: SessionMember; spaces: Space[] }) => {
  const overview = await teamOverview(me, spaces)
  return (
    <>
      {overview.missed.length > 0 && (
        <output className="text-destructive block p-5 text-sm">Da aggiornare · {overview.missed.join(', ')}</output>
      )}
      {overview.rows.length ? <Rows items={overview.rows} showSpace /> : <Empty>Tutto in pari.</Empty>}
      {overview.partial.length > 0 && (
        <p className="text-muted-foreground px-5 pb-5 text-sm">Cronologia parziale · {overview.partial.join(', ')}</p>
      )}
    </>
  )
}

interface SpacesPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default function SpacesPage({ searchParams }: SpacesPageProps) {
  return (
    <Suspense fallback={<SpacesSkeleton />}>
      <Spaces searchParams={searchParams} />
    </Suspense>
  )
}

const Spaces = async ({ searchParams }: SpacesPageProps) => {
  const me = await getSessionUser()
  if (!me) {
    const { href } = await nextStep(me)
    redirect(href)
  }
  const [pending, spaces] = await Promise.all([pendingInvitations(me.userId), reachableSpaces(db, me.userId)])
  if (!me.onboarded) {
    const step = await nextStep(me)
    if (!pending.length && step.kind === 'onboarding') {
      redirect(step.href)
    }
    return (
      <AuthCard title={pending.length ? 'I tuoi inviti' : NO_SPACES}>
        {pending.length ? <Invitations pending={pending} /> : <p className={body}>{ASK_FOR_ACCESS}</p>}
        <p className="text-sm wrap-anywhere">
          Account attivo · <strong className="font-semibold">{me.email}</strong>
        </p>
        <SignOutButton className="button self-start" label="Cambia account" destination={ACCOUNT_PATHS.signIn} />
      </AuthCard>
    )
  }
  const inTeam = spaces.some(({ side }) => side === 'team')
  return (
    <Frame header={<FrameHeader me={me} />}>
      <div className="mb-7">
        <h1 className={heading}>{spaces.length || pending.length ? 'I tuoi spazi' : NO_SPACES}</h1>
        {!spaces.length && !pending.length && <p className={`mt-1.5 ${body}`}>{ASK_FOR_ACCESS}</p>}
      </div>
      <div className={inTeam ? 'grid items-start gap-6 lg:grid-cols-[minmax(300px,0.85fr)_minmax(0,1.65fr)]' : 'max-w-2xl'}>
        <div className="flex min-w-0 flex-col gap-4">
          {pending.length > 0 && (
            <Panel className="border-primary/40 space-y-5 p-5 sm:p-6">
              <h2 className={subheading}>I tuoi inviti</h2>
              <Invitations pending={pending} />
            </Panel>
          )}
          {spaces.length > 0 && (
            <Panel>
              <ul className="divide-y">
                {spaces.map((space) => {
                  const internal = !isShared(space)
                  return (
                    <li key={space.id}>
                      <Link className={cn('group hover:bg-muted rounded-xl', SPACE_ROW)} href={spaceEntry(space)}>
                        <span
                          className={`grid size-10 shrink-0 place-items-center rounded-xl text-base font-semibold ${
                            internal ? 'bg-secondary text-muted-foreground' : 'bg-accent text-primary'
                          }`}
                        >
                          {internal ? <LockKeyhole size={18} /> : space.name.slice(0, 2).toUpperCase()}
                        </span>
                        <span className="min-w-0 flex-1">
                          <strong className="group-hover:text-primary block font-semibold">{spaceTitle(space)}</strong>
                          <span className="text-muted-foreground text-[13px]">{internal ? 'Solo il team' : sharingLabel(space)}</span>
                        </span>
                        <ChevronRight className="text-muted-foreground shrink-0" size={17} aria-hidden />
                      </Link>
                    </li>
                  )
                })}
              </ul>
            </Panel>
          )}
          {me.isAdmin && <NewSpace owner={me.handle} open={createsSpace(await searchParams)} />}
        </div>
        {inTeam && (
          <Panel>
            <div className="space-y-1 border-b p-5 sm:px-6">
              <h2 className={subheading}>Da seguire</h2>
            </div>
            <Suspense
              fallback={
                <SkeletonStatus label="Caricamento delle richieste da seguire…">
                  <RequestRowsSkeleton />
                </SkeletonStatus>
              }
            >
              <Overview me={me} spaces={spaces} />
            </Suspense>
          </Panel>
        )}
      </div>
    </Frame>
  )
}
