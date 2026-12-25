import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'

import { AuthForm } from '@/components/account/auth-form'
import { AuthCard, InvalidInvite, PRIMARY_BUTTON, TextLink } from '@/components/account/form-ui'
import { SignOutButton } from '@/components/account/sign-out-button'
import { AuthCardSkeleton } from '@/components/account/skeletons'
import { nextStep, pathAfterInvitation } from '@/lib/accounts/entry'
import { findInvitation } from '@/lib/accounts/invitations'
import { ACCOUNT_PATHS, INVITE_PARAM, invitePath } from '@/lib/accounts/routes'
import { getSessionUser } from '@/lib/session'

export const metadata: Metadata = { title: 'Registrati — T-Board' }

export default function SignUpPage(props: PageProps<'/sign-up'>) {
  return (
    <Suspense fallback={<AuthCardSkeleton />}>
      <SignUp {...props} />
    </Suspense>
  )
}

const SignUp = async ({ searchParams }: PageProps<'/sign-up'>) => {
  const me = await getSessionUser()
  const query = await searchParams
  const token = query[INVITE_PARAM]

  if (typeof token === 'string' && token) {
    const invite = await findInvitation(token)
    if (me) {
      if (!invite || me.email === invite.email) {
        redirect(pathAfterInvitation(token))
      }
      return (
        <AuthCard title="Hai aperto un altro account" subtitle="L’invito è per un altro indirizzo email.">
          <p className="text-sm wrap-anywhere">
            Account attivo · <strong>{me.email}</strong>
          </p>
          <SignOutButton className={PRIMARY_BUTTON} label="Cambia account" destination={invitePath(token)} />
          <TextLink href="/">Torna a T-Board</TextLink>
        </AuthCard>
      )
    }
    if (!invite) {
      return <InvalidInvite />
    }
    return <AuthForm invite={{ token, email: invite.email, inviter: invite.inviter }} next={pathAfterInvitation(token)} />
  }

  if (me) {
    const { href } = await nextStep(me)
    redirect(href)
  }
  return (
    <AuthCard title="T-Board è solo su invito">
      <div className="flex flex-col gap-2 text-sm leading-relaxed">
        <p>
          Non hai un invito? <TextLink href={ACCOUNT_PATHS.requestInvite}>Richiedilo qui</TextLink>. Ti scriveremo quando sarà approvato.
        </p>
        <p>
          Hai già un account? <TextLink href={ACCOUNT_PATHS.signIn}>Accedi</TextLink>
        </p>
        <p className="text-muted-foreground">
          Sei l’amministratore? <TextLink href={ACCOUNT_PATHS.adminAccess}>Ricevi il link di accesso</TextLink>
        </p>
      </div>
    </AuthCard>
  )
}
