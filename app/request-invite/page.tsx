import type { Metadata } from 'next'

import { AuthCard, TextLink } from '@/components/account/form-ui'
import { RequestInviteForm } from '@/components/onboarding/request-invite-form'
import { ACCOUNT_PATHS } from '@/lib/accounts/routes'

export const metadata: Metadata = { title: 'Richiedi un invito — T-Board' }

export default function RequestInvitePage() {
  return (
    <AuthCard title="Richiedi un invito">
      <RequestInviteForm />
      <p className="text-muted-foreground text-sm">
        Hai già un account? <TextLink href={ACCOUNT_PATHS.signIn}>Accedi</TextLink>
      </p>
    </AuthCard>
  )
}
