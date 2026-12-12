import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { readAuthorization } from '@/lib/auth'
import type { AuthorizationParams } from '@/lib/accounts/oauth-query'
import { signInNotice } from '@/lib/accounts/routes'
import { HOME_PATH } from '@/lib/channels/routes'
import { getSessionUser } from '@/lib/session'
import { SignInForm } from '@/components/auth-form'
import { resendVerificationLink } from './actions'
import { AuthCard } from '@/components/account/form-ui'

export const metadata: Metadata = { title: 'Accedi — Bacheca' }

export default async function SignInPage({ searchParams }: { searchParams: Promise<AuthorizationParams> }) {
  const params = await searchParams
  const authorization = await readAuthorization(params)
  if (authorization.state === 'invalid') {
    return (
      <AuthCard title="Richiesta scaduta">
        <p className="text-sm leading-relaxed text-muted-foreground">
          Il link di autorizzazione è scaduto o è stato modificato. Torna all’applicazione che vuoi collegare e avvia di nuovo la
          connessione.
        </p>
      </AuthCard>
    )
  }
  // OAuth prompt=login can require a new sign-in even with a valid session.
  if (!authorization.query && (await getSessionUser())) redirect(HOME_PATH)
  return <SignInForm oauthQuery={authorization.query} notice={signInNotice(params)} sendVerificationLink={resendVerificationLink} />
}
