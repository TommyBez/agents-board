import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'

import { AuthForm } from '@/components/account/auth-form'
import { AuthCard, InvalidInvite, LINK_CLASS, PRIMARY_BUTTON } from '@/components/account/form-ui'
import { SignOutButton } from '@/components/account/sign-out-button'
import { AuthCardSkeleton } from '@/components/account/skeletons'
import { nextStep, pathAfterInvitation } from '@/lib/accounts/entry'
import { findInvitation } from '@/lib/accounts/invitations'
import { ACCOUNT_PATHS, INVITE_PARAM } from '@/lib/accounts/routes'
import { getSessionUser } from '@/lib/session'

export const metadata: Metadata = { title: 'Registrati — T-Board' }

interface SignUpPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default function SignUpPage({ searchParams }: SignUpPageProps) {
  return (
    <Suspense fallback={<AuthCardSkeleton />}>
      <SignUp searchParams={searchParams} />
    </Suspense>
  )
}

const SignUp = async ({ searchParams }: SignUpPageProps) => {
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
          <SignOutButton className={PRIMARY_BUTTON} label="Cambia account" />
          <Link className={LINK_CLASS} href="/">
            Torna a T-Board
          </Link>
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
          Non hai un invito?{' '}
          <Link href={ACCOUNT_PATHS.requestInvite} className={LINK_CLASS}>
            Richiedilo qui
          </Link>
          . Ti scriveremo quando sarà approvato.
        </p>
        <p>
          Hai già un account?{' '}
          <Link href={ACCOUNT_PATHS.signIn} className={LINK_CLASS}>
            Accedi
          </Link>
        </p>
        <p className="text-muted-foreground">
          Sei l’amministratore?{' '}
          <Link href={ACCOUNT_PATHS.adminAccess} className={LINK_CLASS}>
            Ricevi il link di accesso
          </Link>
        </p>
      </div>
    </AuthCard>
  )
}
