import { CheckCircle2 } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'

import { AuthForm } from '@/components/account/auth-form'
import { AuthCard, LINK_CLASS, PRIMARY_BUTTON } from '@/components/account/form-ui'
import { SignOutButton } from '@/components/account/sign-out-button'
import { AuthCardSkeleton } from '@/components/account/skeletons'
import { ConfirmInvitation, confirmationTitle, invitationRole, inviterName } from '@/components/spaces/confirm-invitation'
import { FocusedTitle } from '@/components/ui/focus'
import { isInvitationToken } from '@/lib/accounts/invitation-token'
import { accountByEmail } from '@/lib/accounts/membership'
import { ACCOUNT_PATHS, invitePath, TOKEN_PARAM, withQuery } from '@/lib/accounts/routes'
import { formatDate } from '@/lib/dates'
import { db } from '@/lib/db'
import { getSessionUser } from '@/lib/session'
import { findInvitation, invitationProblem, UNKNOWN_INVITATION } from '@/lib/spaces/invitations'
import type { Invitation } from '@/lib/spaces/invitations'
import { spaceTitle } from '@/lib/spaces/model'
import { returnTo, spaceEntry } from '@/lib/spaces/routes'

export const metadata: Metadata = { title: 'Your invitation — T-Board', referrer: 'no-referrer' }

const CONFIRMATION = 'confirm-invitation'

interface InvitePageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default function InvitePage({ searchParams }: InvitePageProps) {
  return (
    <Suspense fallback={<AuthCardSkeleton />}>
      <Invite searchParams={searchParams} />
    </Suspense>
  )
}

const Invite = async ({ searchParams }: InvitePageProps) => {
  const query = await searchParams
  const token = query[TOKEN_PARAM]
  const invitation = isInvitationToken(token) ? await findInvitation(token) : null
  if (!isInvitationToken(token) || !invitation) {
    return <Refusal title="Invitation not found" problem={UNKNOWN_INVITATION} />
  }
  const problem = invitationProblem(invitation)
  if (problem !== null) {
    return <Refusal title="This invitation is not active" problem={problem} firstAccess={invitation.inviter === null} />
  }
  const me = await getSessionUser()
  if (me && me.email !== invitation.email) {
    return <OtherAccount active={me.email} invited={invitation.email} />
  }
  const { space, state } = invitation
  if (state === 'accepted') {
    redirect(me ? spaceEntry(space) : withQuery(ACCOUNT_PATHS.signIn, returnTo(space.path)?.query))
  }
  if (me) {
    return (
      <AuthCard
        step={me.onboarded ? undefined : 3}
        title={
          <FocusedTitle>
            <span id={CONFIRMATION}>{confirmationTitle(invitation)}</span>
          </FocusedTitle>
        }
      >
        <p className="flex items-start gap-2 text-sm wrap-anywhere">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-700" aria-hidden />
          {me.email}
        </p>
        <ConfirmInvitation invitation={invitation} titleId={CONFIRMATION} />
      </AuthCard>
    )
  }
  const account = await accountByEmail(db, invitation.email)
  return (
    <AuthForm
      invite={{
        token,
        email: invitation.email,
        title: `You have an invitation to ${spaceTitle(space)}`,
        summary: <InvitationSummary invitation={invitation} />,
        firstAccess: account === null,
      }}
      next={invitePath(token)}
    />
  )
}

const InvitationSummary = ({ invitation }: { invitation: Invitation }) => {
  const { space, expiresAt } = invitation
  const inviter = inviterName(invitation)
  const role = <strong className="text-foreground font-semibold">{invitationRole(invitation)}</strong>
  return (
    <div className="space-y-2 wrap-anywhere">
      {inviter === null ? (
        <p>You are joining as {role}.</p>
      ) : (
        <p>
          <strong className="text-foreground font-semibold">{inviter}</strong> invites you to {spaceTitle(space)} as {role}.
        </p>
      )}
      <p className="text-foreground">{space.purpose}</p>
      <p className="text-sm">Valid until {formatDate(expiresAt, 'dayTime')}.</p>
    </div>
  )
}

const OtherAccount = ({ active, invited }: { active: string; invited: string }) => (
  <AuthCard
    title="The invitation is for another email address"
    subtitle={
      <p className="wrap-anywhere">
        It was sent to <strong className="text-foreground font-semibold">{invited}</strong>.
      </p>
    }
  >
    <p className="text-sm wrap-anywhere">
      Active account · <strong className="font-semibold">{active}</strong>
    </p>
    <SignOutButton className={PRIMARY_BUTTON} label="Switch account" />
    <Link className={LINK_CLASS} href="/">
      Back to T-Board
    </Link>
  </AuthCard>
)

const Refusal = ({ title, problem, firstAccess = false }: { title: string; problem: string; firstAccess?: boolean }) => (
  <AuthCard title={title} subtitle={problem}>
    <Link href={firstAccess ? ACCOUNT_PATHS.adminAccess : '/'} className={LINK_CLASS}>
      {firstAccess ? 'Get the sign-in link' : 'Go to T-Board'}
    </Link>
  </AuthCard>
)
