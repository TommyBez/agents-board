import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'

import { AuthCard } from '@/components/account/form-ui'
import { AuthCardSkeleton } from '@/components/account/skeletons'
import { ContinueAuthorization } from '@/components/onboarding/continue-authorization'
import { OnboardingForm } from '@/components/onboarding/onboarding-form'
import { readAuthorization } from '@/lib/accounts/authorization'
import type { PageParams } from '@/lib/accounts/authorization'
import { nextStep } from '@/lib/accounts/entry'
import { suggestedName } from '@/lib/accounts/profiles'
import { getSessionUser } from '@/lib/session'
import { spaceTitle } from '@/lib/spaces/model'
import { spaceReturn } from '@/lib/spaces/routes'

import { completeOnboarding } from './actions'

export const metadata: Metadata = { title: 'Benvenuto — T-Board' }

export default function OnboardingPage({ searchParams }: { searchParams: Promise<PageParams> }) {
  return (
    <Suspense fallback={<AuthCardSkeleton fields={4} />}>
      <Onboarding searchParams={searchParams} />
    </Suspense>
  )
}

const Onboarding = async ({ searchParams }: { searchParams: Promise<PageParams> }) => {
  const params = await searchParams
  const authorization = await readAuthorization(params)
  const target = authorization.state === 'absent' ? spaceReturn(params) : null
  const me = await getSessionUser()
  const step = await nextStep(me, { authorization: authorization.query, target })
  if (step.kind === 'authorize') {
    return (
      <AuthCard title="Collega un agente">
        <ContinueAuthorization />
      </AuthCard>
    )
  }
  if (!me || step.kind !== 'onboarding') {
    redirect(step.href)
  }

  return (
    <AuthCard step={4} title="Come vuoi presentarti?" subtitle={step.space ? `Profilo visibile in ${spaceTitle(step.space)}` : undefined}>
      {authorization.state === 'invalid' && (
        <output className="bg-secondary block rounded-md px-3 py-2 text-sm leading-relaxed">
          Richiesta di collegamento scaduta. Riconnetti l’agente dopo la registrazione.
        </output>
      )}
      <OnboardingForm
        email={me.email}
        destination={step.space ? spaceTitle(step.space) : 'T-Board'}
        canConnect={step.space?.canConnect === true}
        save={completeOnboarding.bind(null, params)}
        continueAuthorization={authorization.state === 'valid'}
        suggestedName={await suggestedName(me.userId)}
      />
    </AuthCard>
  )
}
