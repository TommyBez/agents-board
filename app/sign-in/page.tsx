import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { verifyOAuthQueryParams } from '@better-auth/oauth-provider'
import { auth } from '@/lib/auth'
import { signedOAuthQuery } from '@/lib/app-url'
import { getSessionUser } from '@/lib/session'
import { SignInForm } from '@/components/auth-form'
import { AuthCard } from '@/components/onboarding/form-ui'

export const metadata: Metadata = { title: 'Accedi — Bacheca' }

interface SignInPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

const NOTICES: Record<string, string> = {
  'verify-failed': 'Il link di conferma non è valido o è scaduto. Accedi: ti invieremo un nuovo link.',
  suspended: 'Il tuo account è sospeso. Per informazioni contatta l’amministratore della bacheca.',
}

export default async function SignInPage({ searchParams }: SignInPageProps) {
  const params = await searchParams
  // An OAuth authorization lands here with a signed query, detected exactly as the auth client
  // detects it (sig plus ba_param): the client then sends it with the sign-in, which continues the
  // authorization. Even a signed-in user sees the form then (e.g. prompt=login).
  const oauthQuery = signedOAuthQuery(params)
  if (oauthQuery && !(await verifyOAuthQueryParams(oauthQuery, (await auth.$context).secret))) {
    return (
      <AuthCard title="Richiesta scaduta">
        <p className="text-sm leading-relaxed text-muted-foreground">
          Il link di autorizzazione è scaduto o è stato modificato. Torna all’applicazione che vuoi collegare e avvia di nuovo la connessione.
        </p>
      </AuthCard>
    )
  }
  if (!oauthQuery && (await getSessionUser())) redirect('/c/generale')
  const notice = typeof params.notice === 'string' ? (NOTICES[params.notice] ?? null) : null
  return <SignInForm oauth={oauthQuery !== null} notice={notice} />
}
