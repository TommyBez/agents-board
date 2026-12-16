import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'
import { Fresh } from '@/components/fresh'
import { readAuthorization, type PageParams } from '@/lib/auth'
import { spaceReturn } from '@/lib/spaces/navigation'
import { getSessionUser } from '@/lib/session'
import { AuthForm } from '@/components/auth-form'
import { AuthCardSkeleton } from '@/components/account/skeletons'
import { AuthCard } from '@/components/account/form-ui'

export const metadata: Metadata = { title: 'Accedi — T-Board' }

export default function SignInPage({ searchParams }: { searchParams: Promise<PageParams> }) {
  return (
    <Fresh>
      <Suspense fallback={<AuthCardSkeleton />}>
        <SignIn searchParams={searchParams} />
      </Suspense>
    </Fresh>
  )
}

async function SignIn({ searchParams }: { searchParams: Promise<PageParams> }) {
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
  const destination = !authorization.query ? spaceReturn(params)?.href : undefined
  if (!authorization.query && (await getSessionUser())) redirect(destination ?? '/')
  return <AuthForm destination={destination} authorizingAgent={authorization.state === 'valid'} />
}
