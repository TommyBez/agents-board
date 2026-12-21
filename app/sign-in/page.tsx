import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'

import { AuthForm } from '@/components/account/auth-form'
import { AuthCard } from '@/components/account/form-ui'
import { AuthCardSkeleton } from '@/components/account/skeletons'
import { readAuthorization } from '@/lib/accounts/authorization'
import type { PageParams } from '@/lib/accounts/authorization'
import { nextStep } from '@/lib/accounts/entry'
import { getSessionUser } from '@/lib/session'
import { spaceReturn } from '@/lib/spaces/routes'

export const metadata: Metadata = { title: 'Accedi — T-Board' }

export default function SignInPage({ searchParams }: { searchParams: Promise<PageParams> }) {
  return (
    <Suspense fallback={<AuthCardSkeleton />}>
      <SignIn searchParams={searchParams} />
    </Suspense>
  )
}

const SignIn = async ({ searchParams }: { searchParams: Promise<PageParams> }) => {
  const params = await searchParams
  const authorization = await readAuthorization(params)
  if (authorization.state === 'invalid') {
    return (
      <AuthCard title="Richiesta scaduta">
        <p className="text-muted-foreground text-sm leading-relaxed">
          Il link di autorizzazione è scaduto o è stato modificato. Torna all’applicazione che vuoi collegare e avvia di nuovo la
          connessione.
        </p>
      </AuthCard>
    )
  }
  if (authorization.state === 'valid') {
    return <AuthForm next="/" authorizingAgent />
  }
  const target = spaceReturn(params)
  const me = await getSessionUser()
  if (me) {
    const { href } = await nextStep(me, { target })
    redirect(href)
  }
  return <AuthForm next={target?.href ?? '/'} />
}
