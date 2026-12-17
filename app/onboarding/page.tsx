import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'
import { Fresh } from '@/components/fresh'
import { readAuthorization, type PageParams } from '@/lib/accounts/authorization'
import { nextStep } from '@/lib/accounts/entry'
import { suggestedName } from '@/lib/accounts/profiles'
import { getSessionUser } from '@/lib/session'
import { spaceReturn } from '@/lib/spaces/routes'
import { AuthCardSkeleton } from '@/components/account/skeletons'
import { AuthCard } from '@/components/account/form-ui'
import { ContinueAuthorization } from '@/components/onboarding/continue-authorization'
import { OnboardingForm } from '@/components/onboarding/onboarding-form'
import { checkHandle, completeOnboarding } from './actions'

export const metadata: Metadata = { title: 'Benvenuto — T-Board' }

export default function OnboardingPage({ searchParams }: { searchParams: Promise<PageParams> }) {
  return (
    <Fresh>
      <Suspense fallback={<AuthCardSkeleton fields={4} />}>
        <Onboarding searchParams={searchParams} />
      </Suspense>
    </Fresh>
  )
}

async function Onboarding({ searchParams }: { searchParams: Promise<PageParams> }) {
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
  if (!me || step.kind !== 'onboarding') redirect(step.href)

  return (
    <AuthCard
      step={3}
      title="Come vuoi presentarti?"
      subtitle={step.space ? `Profilo visibile in ${step.space.name}` : 'Profilo visibile al team'}
    >
      {authorization.state === 'invalid' && (
        <p role="status" className="rounded-md bg-secondary px-3 py-2 text-sm leading-relaxed">
          Richiesta di collegamento scaduta. Riconnetti l’agente dopo la registrazione.
        </p>
      )}
      <OnboardingForm
        email={me.email}
        next={step.next}
        shared={Boolean(step.space) || !me.internal}
        checkHandle={checkHandle}
        save={completeOnboarding}
        continueAuthorization={authorization.state === 'valid'}
        suggestedName={await suggestedName(me.userId)}
      />
    </AuthCard>
  )
}
