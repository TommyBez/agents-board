import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'

import { requestAdminAccessAction } from '@/app/request-invite/actions'
import { AuthCard, LINK_CLASS } from '@/components/account/form-ui'
import { FieldsSkeleton } from '@/components/account/skeletons'
import { AdminAccessRequestForm } from '@/components/onboarding/request-invite-form'
import { nextStep } from '@/lib/accounts/entry'
import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import { db } from '@/lib/db'
import { getSessionUser } from '@/lib/session'
import { membership } from '@/lib/spaces/access'
import { INTERNAL } from '@/lib/spaces/identity'

export const metadata: Metadata = { title: 'Admin access — T-Board' }

const AccessForm = async () => {
  const me = await getSessionUser()
  if (me && (!me.isAdmin || (await membership(db, me.userId, INTERNAL)))) {
    const { href } = await nextStep(me)
    redirect(href)
  }
  return <AdminAccessRequestForm request={requestAdminAccessAction} />
}

export default function AdminAccessPage() {
  return (
    <AuthCard title="Admin access" subtitle="Invitation reserved for the admin’s address.">
      <Suspense fallback={<FieldsSkeleton />}>
        <AccessForm />
      </Suspense>
      <p className="text-muted-foreground text-sm">
        Already created your account?{' '}
        <Link href={ACCOUNT_PATHS.signIn} className={LINK_CLASS}>
          Sign in
        </Link>
      </p>
    </AuthCard>
  )
}
