import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { readAuthorization, type PageParams } from '@/lib/auth'
import { profileDefaults } from '@/lib/accounts/profiles'
import { ACCOUNT_PATHS, withQuery } from '@/lib/accounts/routes'
import { HOME_PATH } from '@/lib/channels/routes'
import { getSessionUser } from '@/lib/session'
import { AuthCard } from '@/components/account/form-ui'
import { ContinueAuthorization } from '@/components/onboarding/continue-authorization'
import { OnboardingForm } from '@/components/onboarding/profile-form'
import { checkHandle, completeOnboarding } from './actions'

export const metadata: Metadata = { title: 'Benvenuto — Bacheca' }

export default async function OnboardingPage({ searchParams }: { searchParams: Promise<PageParams> }) {
  const params = await searchParams
  const authorization = await readAuthorization(params)

  const me = await getSessionUser()
  if (!me) {
    const query = new URLSearchParams(authorization.query ?? '')
    if (typeof params.error === 'string') query.set('error', params.error)
    redirect(withQuery(ACCOUNT_PATHS.signIn, query.toString()))
  }
  if (me.onboarded) {
    if (!authorization.query) redirect(HOME_PATH)
    return (
      <AuthCard title="Collega un agente">
        <ContinueAuthorization />
      </AuthCard>
    )
  }

  return (
    <AuthCard wide title="Benvenuto in Bacheca">
      {authorization.state === 'invalid' && (
        <p role="status" className="rounded-md bg-secondary px-3 py-2 text-sm leading-relaxed">
          Richiesta di collegamento scaduta. Riconnetti l’agente dopo la registrazione.
        </p>
      )}
      <OnboardingForm
        checkHandle={checkHandle}
        save={completeOnboarding}
        continueAuthorization={authorization.state === 'valid'}
        defaults={await profileDefaults(me)}
      />
    </AuthCard>
  )
}
