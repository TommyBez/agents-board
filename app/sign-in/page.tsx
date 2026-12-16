import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { readAuthorization, type PageParams } from '@/lib/auth'
import { HOME_PATH } from '@/lib/channels/routes'
import { getSessionUser } from '@/lib/session'
import { SignInForm } from '@/components/auth-form'
import { resendVerificationLink } from './actions'
import { AuthCard } from '@/components/account/form-ui'

export const metadata: Metadata = { title: 'Accedi — T-Board' }

export default async function SignInPage({ searchParams }: { searchParams: Promise<PageParams> }) {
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
  if (!authorization.query && (await getSessionUser())) redirect(HOME_PATH)
  const notice = params.error ? 'Link di conferma non valido o scaduto. Accedi per riceverne un altro.' : undefined
  return <SignInForm oauthQuery={authorization.query} notice={notice} sendVerificationLink={resendVerificationLink} />
}
