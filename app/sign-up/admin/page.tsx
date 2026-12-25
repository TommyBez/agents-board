import type { Metadata } from 'next'
import { Suspense } from 'react'

import { AuthCard, SignInLink } from '@/components/account/form-ui'
import { FieldsSkeleton } from '@/components/account/skeletons'
import { AdminAccessRequestForm } from '@/components/onboarding/request-invite-form'
import { enter, getSessionUser } from '@/lib/session'

export const metadata: Metadata = { title: 'Accesso amministratore — T-Board' }

export default function AdminAccessPage() {
  return (
    <AuthCard title="Accesso amministratore" subtitle="Invito riservato all’indirizzo dell’amministratore.">
      <Suspense fallback={<FieldsSkeleton />}>
        {getSessionUser().then(async (me) => (me ? await enter(me) : <AdminAccessRequestForm />))}
      </Suspense>
      <p className="text-muted-foreground text-sm">
        Hai già creato l’account? <SignInLink />
      </p>
    </AuthCard>
  )
}
