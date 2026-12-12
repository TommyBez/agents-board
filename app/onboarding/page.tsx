import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { readAuthorization } from '@/lib/auth'
import type { AuthorizationParams } from '@/lib/accounts/oauth-query'
import { profileDefaults } from '@/lib/accounts/profiles'
import { signInPath } from '@/lib/accounts/routes'
import { HOME_PATH } from '@/lib/channels/routes'
import { getSessionUser } from '@/lib/session'
import { AuthCard } from '@/components/account/form-ui'
import { ContinueAuthorization } from '@/components/onboarding/continue-authorization'
import { OnboardingForm } from '@/components/onboarding/profile-form'
import { checkHandle, completeOnboarding } from './actions'

export const metadata: Metadata = { title: 'Benvenuto — Bacheca' }

export default async function OnboardingPage({ searchParams }: { searchParams: Promise<AuthorizationParams> }) {
  const params = await searchParams
  const authorization = await readAuthorization(params)

  const me = await getSessionUser()
  // The email verification link redirects here with ?error=… when its token is invalid or expired.
  if (!me) redirect(signInPath(authorization.query, params.error ? 'verify-failed' : undefined))
  if (me.onboarded) {
    if (!authorization.query) redirect(HOME_PATH)
    return (
      <AuthCard title="Collega un agente">
        <ContinueAuthorization />
      </AuthCard>
    )
  }

  return (
    <AuthCard wide title={me.handle ? 'Completa il tuo profilo' : 'Benvenuto in Bacheca'}>
      {authorization.state === 'invalid' && (
        <p role="status" className="rounded-md bg-secondary px-3 py-2 text-sm leading-relaxed">
          Richiesta di collegamento scaduta. Riconnetti l’agente dopo la registrazione.
        </p>
      )}
      <OnboardingForm
        handle={me.handle}
        checkHandle={checkHandle}
        save={completeOnboarding}
        continueAuthorization={authorization.state === 'valid'}
        defaults={await profileDefaults(me)}
      />
    </AuthCard>
  )
}
