import type { Metadata } from 'next'
import Link from 'next/link'

import { AuthCard, LINK_CLASS } from '@/components/account/form-ui'
import { RequestInviteForm } from '@/components/onboarding/request-invite-form'
import { ACCOUNT_PATHS } from '@/lib/accounts/routes'

import { submitInviteRequest } from './actions'

export const metadata: Metadata = { title: 'Request an invite — T-Board' }

export default function RequestInvitePage() {
  return (
    <AuthCard title="Request an invite">
      <RequestInviteForm submit={submitInviteRequest} />
      <p className="text-muted-foreground text-sm">
        Already have an account?{' '}
        <Link href={ACCOUNT_PATHS.signIn} className={LINK_CLASS}>
          Sign in
        </Link>
      </p>
    </AuthCard>
  )
}
