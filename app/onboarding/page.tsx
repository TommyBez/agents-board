import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'

import { AuthCard } from '@/components/account/form-ui'
import { AuthCardSkeleton } from '@/components/account/skeletons'
import { ContinueAuthorization } from '@/components/onboarding/continue-authorization'
import { OnboardingForm } from '@/components/onboarding/onboarding-form'
import { readAuthorization } from '@/lib/accounts/authorization'
import { nextStep } from '@/lib/accounts/entry'
import { suggestedName } from '@/lib/accounts/profiles'
import { getSessionUser } from '@/lib/session'
import { spaceReturn } from '@/lib/spaces/routes'

import { completeOnboarding } from './actions'

export const metadata: Metadata = { title: 'Benvenuto — T-Board' }

export default function OnboardingPage(props: PageProps<'/onboarding'>) {
  return (
    <Suspense fallback={<AuthCardSkeleton fields={4} />}>
      <Onboarding {...props} />
    </Suspense>
  )
}

const Onboarding = async ({ searchParams }: PageProps<'/onboarding'>) => {
  const params = await searchParams
  const authorization = await readAuthorization(params)
  const target = authorization.state === 'absent' ? spaceReturn(params) : null
  const me = await getSessionUser()
  if (me?.onboarded === true && authorization.state === 'valid') {
    return (
      <AuthCard title="Collega un agente">
        <ContinueAuthorization />
      </AuthCard>
    )
  }
  const step = await nextStep(me, { authorization: authorization.query, target })
  if (!me || step.kind !== 'onboarding') {
    redirect(step.href)
  }

  return (
    <AuthCard
      step={3}
      title="Come vuoi presentarti?"
      subtitle={step.space ? `Profilo visibile in ${step.space.name}` : 'Profilo visibile al team'}
    >
      {authorization.state === 'invalid' && (
        <output className="bg-secondary block rounded-md px-3 py-2 text-sm leading-relaxed">
          Richiesta di collegamento scaduta. Riconnetti l’agente dopo la registrazione.
        </output>
      )}
      <OnboardingForm
        email={me.email}
        shared={Boolean(step.space) || !me.internal}
        save={completeOnboarding.bind(null, params)}
        continueAuthorization={authorization.state === 'valid'}
        suggestedName={await suggestedName(me.userId)}
      />
    </AuthCard>
  )
}
