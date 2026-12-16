import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { ACCOUNT_PATHS, INVITE_PARAM } from '@/lib/accounts/routes'
import { HOME_PATH } from '@/lib/channels/routes'
import { getSessionUser } from '@/lib/session'
import { findUsableInvite } from '@/lib/invites'
import { resendVerificationLink } from '@/app/sign-in/actions'
import { SignUpForm } from '@/components/auth-form'
import { AuthCard, LINK_CLASS } from '@/components/account/form-ui'

export const metadata: Metadata = { title: 'Registrati — T-Board' }

interface SignUpPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function SignUpPage({ searchParams }: SignUpPageProps) {
  if (await getSessionUser()) redirect(HOME_PATH)
  const token = (await searchParams)[INVITE_PARAM]

  if (typeof token === 'string' && token) {
    const invite = await findUsableInvite(token)
    if (!invite) {
      return (
        <AuthCard title="Invito non valido" subtitle="Questo link di invito non funziona più: potrebbe essere scaduto, già usato o revocato.">
          <p className="text-sm leading-relaxed text-pretty">
            Puoi{' '}
            <Link href={ACCOUNT_PATHS.requestInvite} className={LINK_CLASS}>
              richiedere un nuovo invito
            </Link>{' '}
            oppure, se hai già un account,{' '}
            <Link href={ACCOUNT_PATHS.signIn} className={LINK_CLASS}>
              accedere
            </Link>
            .
          </p>
        </AuthCard>
      )
    }
    return <SignUpForm invite={{ token, email: invite.email }} sendVerificationLink={resendVerificationLink} />
  }

  return (
    <AuthCard title="T-Board è solo su invito" subtitle="Per entrare ti serve il link di invito che ricevi via email.">
      <div className="flex flex-col gap-2 text-sm leading-relaxed">
        <p>
          Non hai un invito?{' '}
          <Link href={ACCOUNT_PATHS.requestInvite} className={LINK_CLASS}>
            Richiedilo qui
          </Link>
          : riceverai un’email quando verrà approvato.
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
