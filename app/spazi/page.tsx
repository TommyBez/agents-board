import { ChevronRight, CirclePlus } from 'lucide-react'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'

import { AuthCard } from '@/components/account/form-ui'
import { SignOutButton } from '@/components/account/sign-out-button'
import { ConfirmInvitation, confirmationTitle } from '@/components/spaces/confirm-invitation'
import { Frame } from '@/components/spaces/frame'
import { FrameHeader } from '@/components/spaces/header'
import { SPACE_ROW, WideAsideLayout } from '@/components/spaces/layouts'
import { OverviewSkeleton, SpacesSkeleton } from '@/components/spaces/skeletons'
import { SpaceDraftForm } from '@/components/spaces/space-draft-form'
import { UnreadCount } from '@/components/spaces/unread-count'
import { SpaceOverview } from '@/components/t-board/space-overview'
import { body, heading, Panel, subheading } from '@/components/ui/panel'
import { RegionError } from '@/components/ui/region-error'
import { nextStep } from '@/lib/accounts/entry'
import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import { db } from '@/lib/db'
import { getSessionUser } from '@/lib/session'
import type { SessionMember } from '@/lib/session'
import { reachableSpaces } from '@/lib/spaces/access'
import { pendingInvitations } from '@/lib/spaces/invitations'
import type { Invitation } from '@/lib/spaces/invitations'
import { spaceState, spaceTitle } from '@/lib/spaces/model'
import type { Space } from '@/lib/spaces/model'
import { createsSpace, spaceEntry } from '@/lib/spaces/routes'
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

const NewSpace = ({ open }: { open: boolean }) => (
  <details className="group rounded-2xl border bg-white open:shadow-sm" open={open}>
    <summary className="text-primary flex min-h-14 list-none items-center gap-2 px-5 text-[15px] font-semibold">
      <CirclePlus aria-hidden size={19} /> Nuovo spazio <ChevronRight className="ml-auto group-open:rotate-90" size={16} aria-hidden />
    </summary>
    <div className="px-5 pb-5">
      <SpaceDraftForm focused={open} />
    </div>
  </details>
)

const SpaceList = ({ me, spaces, depth }: { me: SessionMember; spaces: Space[]; depth: number }) => (
  <Panel className="overflow-hidden">
    <h2 className={`${subheading} border-b px-5 py-4`}>I tuoi spazi</h2>
    <ul className="divide-y">
      {spaces.map((space) => (
        <li key={space.id}>
          <Link className={cn('group hover:bg-muted', SPACE_ROW)} href={spaceEntry(space)}>
            <span
              aria-hidden
              className="bg-accent text-primary grid size-10 shrink-0 place-items-center rounded-xl text-base font-semibold"
            >
              {space.name.slice(0, 2).toUpperCase()}
            </span>
            <span className="min-w-0 flex-1">
              <strong className="group-hover:text-primary block font-semibold">{spaceTitle(space)}</strong>
              <span className="text-muted-foreground line-clamp-2 text-[13px]">{space.purpose}</span>
              {space.status !== 'active' && <span className="text-[13px] font-medium">{spaceState[space.status]}</span>}
            </span>
            <UnreadCount depth={depth} me={me} space={space.path} />
            <ChevronRight className="text-muted-foreground shrink-0" size={17} aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  </Panel>
)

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
  const invited = pending.length > 0 && (
    <Panel className="border-primary/40 space-y-5 p-5 sm:p-6">
      <h2 className={subheading}>I tuoi inviti</h2>
      <Invitations pending={pending} />
    </Panel>
  )
  const query = await searchParams
  const requested = Number(query.letture)
  const depth = Number.isSafeInteger(requested) && requested > 1 ? requested : 1
  const newSpace = me.isAdmin && <NewSpace open={createsSpace(query)} />
  return (
    <Frame header={<FrameHeader me={me} />}>
      <div className="mb-7">
        <h1 className={heading}>{spaces.length || pending.length ? 'Home' : NO_SPACES}</h1>
        {!spaces.length && !pending.length && <p className={`mt-1.5 ${body}`}>{ASK_FOR_ACCESS}</p>}
      </div>
      {spaces.length ? (
        <WideAsideLayout
          aside={
            <>
              <SpaceList me={me} spaces={spaces} depth={depth} />
              {newSpace}
            </>
          }
        >
          {invited}
          <RegionError label="le tue attività">
            <Suspense fallback={<OverviewSkeleton />}>
              <SpaceOverview me={me} depth={depth} />
            </Suspense>
          </RegionError>
        </WideAsideLayout>
      ) : (
        <div className="max-w-2xl space-y-5">
          {invited}
          {newSpace}
        </div>
      )}
    </Frame>
  )
}
