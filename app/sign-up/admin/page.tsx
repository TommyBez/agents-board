import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'

import { AuthCard, TextLink } from '@/components/account/form-ui'
import { FieldsSkeleton } from '@/components/account/skeletons'
import { AdminAccessRequestForm } from '@/components/onboarding/request-invite-form'
import { nextStep } from '@/lib/accounts/entry'
import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import { getSessionUser } from '@/lib/session'

export const metadata: Metadata = { title: 'Accesso amministratore — T-Board' }

const AccessForm = async () => {
  const me = await getSessionUser()
  if (me) {
    const { href } = await nextStep(me)
    redirect(href)
  }
  return <AdminAccessRequestForm />
}

export default function AdminAccessPage() {
  return (
    <AuthCard title="Accesso amministratore" subtitle="Invito riservato all’indirizzo dell’amministratore.">
      <Suspense fallback={<FieldsSkeleton />}>
        <AccessForm />
      </Suspense>
      <p className="text-muted-foreground text-sm">
        Hai già creato l’account? <TextLink href={ACCOUNT_PATHS.signIn}>Accedi</TextLink>
      </p>
    </AuthCard>
  )
}
