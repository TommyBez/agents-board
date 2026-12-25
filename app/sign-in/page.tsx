import type { Metadata } from 'next'
import { Suspense } from 'react'

import { AuthForm } from '@/components/account/auth-form'
import { AuthCard } from '@/components/account/form-ui'
import { AuthCardSkeleton } from '@/components/account/skeletons'
import { readAuthorization } from '@/lib/accounts/authorization'
import { enter } from '@/lib/accounts/entry'
import { getSessionUser } from '@/lib/session'

export const metadata: Metadata = { title: 'Accedi — T-Board' }

export default function SignInPage(props: PageProps<'/sign-in'>) {
  return (
    <Suspense fallback={<AuthCardSkeleton />}>
      <SignIn {...props} />
    </Suspense>
  )
}

const SignIn = async ({ searchParams }: PageProps<'/sign-in'>) => {
  const { state, target } = await readAuthorization(await searchParams)
  if (state === 'invalid') {
    return (
      <AuthCard title="Richiesta scaduta">
        <p className="text-muted-foreground text-sm leading-relaxed">
          Il link di autorizzazione è scaduto o è stato modificato. Torna all’applicazione che vuoi collegare e avvia di nuovo la
          connessione.
        </p>
      </AuthCard>
    )
  }
  if (state === 'valid') {
    return <AuthForm next="/" authorizingAgent />
  }
  const me = await getSessionUser()
  if (me) {
    return await enter(me, { target })
  }
  return <AuthForm next={target?.href ?? '/'} />
}
