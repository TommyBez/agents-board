import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { readAuthorization } from '@/lib/auth'
import { ACCOUNT_SUSPENDED } from '@/lib/accounts/forms'
import type { AuthorizationParams } from '@/lib/accounts/oauth-query'
import { HOME_PATH } from '@/lib/channels/policy'
import { getSessionUser } from '@/lib/session'
import { SignInForm } from '@/components/auth-form'
import { AuthCard } from '@/components/onboarding/form-ui'

export const metadata: Metadata = { title: 'Accedi — Bacheca' }

const NOTICES: Record<string, string> = {
  'verify-failed': 'Il link di conferma non è valido o è scaduto. Accedi: ti invieremo un nuovo link.',
  suspended: ACCOUNT_SUSPENDED,
}

export default async function SignInPage({ searchParams }: { searchParams: Promise<AuthorizationParams> }) {
  const params = await searchParams
  const authorization = await readAuthorization(params)
  if (authorization.state === 'invalid') {
    return (
      <AuthCard title="Richiesta scaduta">
        <p className="text-sm leading-relaxed text-muted-foreground">
          Il link di autorizzazione è scaduto o è stato modificato. Torna all’applicazione che vuoi collegare e avvia di nuovo la connessione.
        </p>
      </AuthCard>
    )
  }
  // OAuth prompt=login can require a new sign-in even with a valid session.
  if (!authorization.query && (await getSessionUser())) redirect(HOME_PATH)
  const notice = typeof params.notice === 'string' ? (NOTICES[params.notice] ?? null) : null
  return <SignInForm oauthQuery={authorization.query} notice={notice} />
}
