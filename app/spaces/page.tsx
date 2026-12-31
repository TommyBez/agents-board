import { LayoutGrid } from 'lucide-react'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'

import { AuthCard } from '@/components/account/form-ui'
import { SignOutButton } from '@/components/account/sign-out-button'
import { ConfirmInvitation, confirmationTitle } from '@/components/spaces/confirm-invitation'
import { HomeInvitations } from '@/components/spaces/home-invitations'
import { HomeSidebar } from '@/components/spaces/home-sidebar'
import { NewSpaceButton } from '@/components/spaces/new-space-button'
import { OverviewSkeleton, SpacesSkeleton } from '@/components/spaces/skeletons'
import { SpaceAvatar } from '@/components/spaces/space-avatar'
import { UnreadCount } from '@/components/spaces/unread-count'
import { PanelHeader } from '@/components/t-board/panel-header'
import { IntentLink } from '@/components/t-board/sidebar-nav'
import { SpaceOverview } from '@/components/t-board/space-overview'
import { WorkspaceFrame } from '@/components/t-board/workspace-frame'
import { body } from '@/components/ui/panel'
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

export const metadata = { title: 'Home — T-Board' }

const NO_SPACES = 'You have no active spaces'
const ASK_FOR_ACCESS = 'Open the invitation you received by email or contact the space manager.'

const OnboardingInvitations = ({ pending }: { pending: Invitation[] }) => (
  <ul className="divide-y">
    {pending.map((invitation) => {
      const titleId = `invitation-${invitation.id}`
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

const MobileSpaceStrip = ({ me, spaces, depth }: { me: SessionMember; spaces: Space[]; depth: number }) => (
  <section aria-label="Your spaces" className="space-y-2 md:hidden">
    <h2 className="eyebrow">Your spaces</h2>
    <div className="flex gap-2 overflow-x-auto pb-1">
      {spaces.map((space) => (
        <IntentLink
          key={space.id}
          href={spaceEntry(space)}
          className="bg-card hover:border-primary/35 inline-flex shrink-0 items-center gap-2 rounded-xl border px-3 py-2 text-sm font-medium shadow-[0_1px_2px_#101e440a]"
        >
          <SpaceAvatar space={space} size="xs" />
          <span className="max-w-[10rem] truncate">{spaceTitle(space)}</span>
          {space.status !== 'active' && <span className="text-muted-foreground text-xs">{spaceState[space.status]}</span>}
          <UnreadCount depth={depth} me={me} space={space.path} />
        </IntentLink>
      ))}
    </div>
  </section>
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
      <AuthCard title={pending.length ? 'Your invitations' : NO_SPACES}>
        {pending.length ? <OnboardingInvitations pending={pending} /> : <p className={body}>{ASK_FOR_ACCESS}</p>}
        <p className="text-sm wrap-anywhere">
          Active account · <strong className="font-semibold">{me.email}</strong>
        </p>
        <SignOutButton className="button self-start" label="Switch account" destination={ACCOUNT_PATHS.signIn} />
      </AuthCard>
    )
  }

  const query = await searchParams
  const requested = Number(query.reads)
  const depth = Number.isSafeInteger(requested) && requested > 1 ? requested : 1
  const activeSpaces = spaces.filter((space) => space.status === 'active')
  const title = spaces.length || pending.length ? 'Home' : NO_SPACES

  return (
    <WorkspaceFrame banner={null} sidebar={<HomeSidebar me={me} spaces={spaces} invitations={pending.length} depth={depth} />}>
      <main className="flex min-h-0 min-w-0 flex-1 flex-col">
        <PanelHeader title={title} icon={LayoutGrid}>
          {me.isAdmin && <NewSpaceButton defaultOpen={createsSpace(query)} className="ml-auto" />}
        </PanelHeader>
        <div className="scroll-pane">
          <div className="mx-auto w-full max-w-[920px] space-y-5 px-4 py-5 wrap-anywhere sm:px-7 sm:py-6">
            {spaces.length > 0 && <MobileSpaceStrip me={me} spaces={spaces} depth={depth} />}
            {pending.length > 0 && <HomeInvitations pending={pending} />}
            {activeSpaces.length > 0 ? (
              <RegionError label="your activity">
                <Suspense fallback={<OverviewSkeleton />}>
                  <SpaceOverview me={me} spaces={activeSpaces} depth={depth} />
                </Suspense>
              </RegionError>
            ) : (
              !pending.length && <p className={body}>{ASK_FOR_ACCESS}</p>
            )}
          </div>
        </div>
      </main>
    </WorkspaceFrame>
  )
}
