import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'
import { Fresh } from '@/components/fresh'
import { nextStep } from '@/lib/accounts/entry'
import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import { getSessionUser } from '@/lib/session'
import { requestAdminAccessAction } from '@/app/request-invite/actions'
import { AdminAccessRequestForm } from '@/components/onboarding/request-invite-form'
import { FieldsSkeleton } from '@/components/account/skeletons'
import { AuthCard, LINK_CLASS } from '@/components/account/form-ui'

export const metadata: Metadata = { title: 'Accesso amministratore — T-Board' }

async function AccessForm() {
  const me = await getSessionUser()
  if (me) redirect((await nextStep(me)).href)
  return <AdminAccessRequestForm request={requestAdminAccessAction} />
}

export default function AdminAccessPage() {
  return (
    <Fresh>
      <AuthCard title="Accesso amministratore" subtitle="Invito riservato all’indirizzo dell’amministratore.">
        <Suspense fallback={<FieldsSkeleton />}>
          <AccessForm />
        </Suspense>
        <p className="text-sm text-muted-foreground">
          Hai già creato l’account?{' '}
          <Link href={ACCOUNT_PATHS.signIn} className={LINK_CLASS}>
            Accedi
          </Link>
        </p>
      </AuthCard>
    </Fresh>
  )
}
