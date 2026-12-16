import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'
import { Fresh } from '@/components/fresh'
import { ACCOUNT_PATHS, INVITE_PARAM } from '@/lib/accounts/routes'
import { acceptPath, SPACE_INVITE } from '@/lib/spaces/model'
import { getSessionUser } from '@/lib/session'
import { findUsableInvite } from '@/lib/invites'
import { AuthForm, InvalidInvite } from '@/components/auth-form'
import { SignOutButton } from '@/components/account/account-menu'
import { AuthCardSkeleton } from '@/components/account/skeletons'
import { AuthCard, LINK_CLASS, PRIMARY_BUTTON } from '@/components/account/form-ui'

export const metadata: Metadata = { title: 'Registrati — T-Board' }

interface SignUpPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default function SignUpPage({ searchParams }: SignUpPageProps) {
  return (
    <Fresh>
      <Suspense fallback={<AuthCardSkeleton />}>
        <SignUp searchParams={searchParams} />
      </Suspense>
    </Fresh>
  )
}

async function SignUp({ searchParams }: SignUpPageProps) {
  const me = await getSessionUser()
  const token = (await searchParams)[INVITE_PARAM]

  if (typeof token === 'string' && token) {
    const invite = await findUsableInvite(token)
    if (me) {
      if (SPACE_INVITE.test(token) && (!invite || me.email === invite.email)) redirect(acceptPath(token))
      if (!invite || me.email === invite.email) redirect('/')
      return (
        <AuthCard title="Hai aperto un altro account" subtitle="L’invito è per un altro indirizzo email.">
          <p className="text-sm wrap-anywhere">
            Account attivo · <strong>{me.email}</strong>
          </p>
          <SignOutButton className={PRIMARY_BUTTON} changeAccount />
          <Link className={LINK_CLASS} href={'/'}>
            Torna a T-Board
          </Link>
        </AuthCard>
      )
    }
    if (!invite) return <InvalidInvite />
    return <AuthForm invite={{ token, ...invite }} />
  }

  if (me) redirect('/')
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
