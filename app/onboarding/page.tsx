import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'
import { Fresh } from '@/components/fresh'
import { readAuthorization, type PageParams } from '@/lib/auth'
import { profileDefaults } from '@/lib/accounts/profiles'
import { ACCOUNT_PATHS, withQuery } from '@/lib/accounts/routes'
import { spaceFor, spacesFor } from '@/lib/spaces/access'
import { pendingInvitations } from '@/lib/spaces/invitations'
import { pool } from '@/lib/db'
import { spaceReturn } from '@/lib/spaces/navigation'
import { getSessionUser } from '@/lib/session'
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
  if (!me) {
    const query = new URLSearchParams(authorization.query ?? target?.query ?? '')
    if (typeof params.error === 'string') query.set('error', params.error)
    redirect(withQuery(ACCOUNT_PATHS.signIn, query.toString()))
  }
  const space = target && typeof params.spazio === 'string' ? await spaceFor(pool, me.userId, params.spazio) : null
  if (me.onboarded) {
    if (!authorization.query) redirect(space && target ? target.href : '/')
    return (
      <AuthCard title="Collega un agente">
        <ContinueAuthorization />
      </AuthCard>
    )
  }

  if (!me.internal && !space && authorization.state === 'absent') {
    const active = await spacesFor(pool, me.userId)
    if (active.length === 1) redirect('/onboarding?spazio=' + active[0].path)
    if (!active.length && (await pendingInvitations(me.userId)).length) redirect('/spazi')
  }

  return (
    <AuthCard
      step={3}
      title="Come vuoi presentarti?"
      subtitle={space ? `Profilo visibile in ${space.name}` : 'Profilo visibile al team'}
    >
      {authorization.state === 'invalid' && (
        <p role="status" className="rounded-md bg-secondary px-3 py-2 text-sm leading-relaxed">
          Richiesta di collegamento scaduta. Riconnetti l’agente dopo la registrazione.
        </p>
      )}
      <OnboardingForm
        email={me.email}
        destination={space ? target?.href : undefined}
        shared={Boolean(space) || !me.internal}
        checkHandle={checkHandle}
        save={completeOnboarding}
        continueAuthorization={authorization.state === 'valid'}
        defaults={await profileDefaults(me)}
      />
    </AuthCard>
  )
}
