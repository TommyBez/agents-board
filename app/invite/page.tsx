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
import { spaceEntry } from '@/lib/channels/routes'
import { formatDate } from '@/lib/dates'
import { db } from '@/lib/db'
import { getSessionUser } from '@/lib/session'
import { findInvitation, invitationProblem, UNKNOWN_INVITATION } from '@/lib/spaces/invitations'
import type { Invitation } from '@/lib/spaces/invitations'
import { spaceTitle } from '@/lib/spaces/model'
import { returnTo } from '@/lib/spaces/return'

export const metadata: Metadata = { title: 'Il tuo invito — T-Board', referrer: 'no-referrer' }

const CONFIRMATION = 'conferma-invito'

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
    return <Refusal title="Invito non trovato" problem={UNKNOWN_INVITATION} />
  }
  const problem = invitationProblem(invitation)
  if (problem !== null) {
    return <Refusal title="Questo invito non è attivo" problem={problem} firstAccess={invitation.inviter === null} />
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
        title: `Hai un invito in ${spaceTitle(space)}`,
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
        <p>Entri come {role}.</p>
      ) : (
        <p>
          <strong className="text-foreground font-semibold">{inviter}</strong> ti invita in {spaceTitle(space)} come {role}.
        </p>
      )}
      <p className="text-foreground">{space.purpose}</p>
      <p className="text-sm">Vale fino al {formatDate(expiresAt, 'dayTime')}.</p>
    </div>
  )
}

const OtherAccount = ({ active, invited }: { active: string; invited: string }) => (
  <AuthCard
    title="L’invito è per un altro indirizzo email"
    subtitle={
      <p className="wrap-anywhere">
        È stato inviato a <strong className="text-foreground font-semibold">{invited}</strong>.
      </p>
    }
  >
    <p className="text-sm wrap-anywhere">
      Account attivo · <strong className="font-semibold">{active}</strong>
    </p>
    <SignOutButton className={PRIMARY_BUTTON} label="Cambia account" />
    <Link className={LINK_CLASS} href="/">
      Torna a T-Board
    </Link>
  </AuthCard>
)

const Refusal = ({ title, problem, firstAccess = false }: { title: string; problem: string; firstAccess?: boolean }) => (
  <AuthCard title={title} subtitle={problem}>
    <Link href={firstAccess ? ACCOUNT_PATHS.adminAccess : '/'} className={LINK_CLASS}>
      {firstAccess ? 'Ricevi il link di accesso' : 'Vai a T-Board'}
    </Link>
  </AuthCard>
)
