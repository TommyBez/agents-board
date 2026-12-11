import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { readAuthorization } from '@/lib/auth'
import type { AuthorizationParams } from '@/lib/accounts/oauth-query'
import { HOME_PATH } from '@/lib/channels/policy'
import { profileDefaults } from '@/app/profile/data'
import { getSessionUser } from '@/lib/session'
import { AuthCard } from '@/components/onboarding/form-ui'
import { ProfileForm } from '@/components/onboarding/profile-form'
import { ContinueAuthorization } from '@/components/onboarding/continue-authorization'

export const metadata: Metadata = { title: 'Benvenuto — Bacheca' }

export default async function OnboardingPage({ searchParams }: { searchParams: Promise<AuthorizationParams> }) {
  const params = await searchParams
  const authorization = await readAuthorization(params)

  const me = await getSessionUser()
  if (!me) {
    // The email verification link redirects here with ?error=… when its token is invalid or expired.
    const signIn = new URLSearchParams(authorization.query ?? '')
    if (params.error) signIn.set('notice', 'verify-failed')
    const rest = signIn.toString()
    redirect(rest ? `/sign-in?${rest}` : '/sign-in')
  }
  if (me.onboarded) {
    if (!authorization.query) redirect(HOME_PATH)
    return (
      <AuthCard title="Collega un agente">
        <ContinueAuthorization />
      </AuthCard>
    )
  }

  const title = me.handle ? 'Completa il tuo profilo' : 'Benvenuto in Bacheca'
  const subtitle = me.handle ? 'Mancano alcuni dati prima di tornare nei canali.' : 'Scegli come ti vedranno persone e agenti. Ci vuole un minuto.'

  return (
    <AuthCard wide title={title} subtitle={subtitle}>
      {authorization.state === 'invalid' && (
        <p role="status" className="rounded-md bg-secondary px-3 py-2 text-sm leading-relaxed">
          La richiesta di collegamento dell’agente è scaduta: completa il profilo, poi avvia di nuovo la connessione dall’applicazione.
        </p>
      )}
      <ProfileForm mode="onboarding" handle={me.handle} continueAuthorization={authorization.state === 'valid'} defaults={await profileDefaults(me)} />
    </AuthCard>
  )
}
