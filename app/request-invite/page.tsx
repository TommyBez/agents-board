import type { Metadata } from 'next'
import Link from 'next/link'
import { Fresh } from '@/components/fresh'
import { AuthCard, LINK_CLASS } from '@/components/account/form-ui'
import { RequestInviteForm } from '@/components/onboarding/request-invite-form'
import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import { submitInviteRequest } from './actions'

export const metadata: Metadata = { title: 'Richiedi un invito — T-Board' }

export default function RequestInvitePage() {
  return (
    <Fresh>
      <AuthCard title="Richiedi un invito">
        <RequestInviteForm submit={submitInviteRequest} />
        <p className="text-sm text-muted-foreground">
          Hai già un account?{' '}
          <Link href={ACCOUNT_PATHS.signIn} className={LINK_CLASS}>
            Accedi
          </Link>
        </p>
      </AuthCard>
    </Fresh>
  )
}
