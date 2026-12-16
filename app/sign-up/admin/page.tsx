import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import { HOME_PATH } from '@/lib/channels/routes'
import { getSessionUser } from '@/lib/session'
import { requestAdminAccessAction } from '@/app/request-invite/actions'
import { AdminAccessRequestForm } from '@/components/onboarding/request-invite-form'
import { AuthCard, LINK_CLASS } from '@/components/account/form-ui'

export const metadata: Metadata = { title: 'Accesso amministratore — T-Board' }

export default async function AdminAccessPage() {
  if (await getSessionUser()) redirect(HOME_PATH)
  return (
    <AuthCard
      title="Accesso amministratore"
      subtitle="L’account amministratore si crea solo con un link inviato all’indirizzo email dell’amministratore: con quel link imposti la password."
    >
      <AdminAccessRequestForm request={requestAdminAccessAction} />
      <p className="text-sm text-muted-foreground">
        Hai già creato l’account?{' '}
        <Link href={ACCOUNT_PATHS.signIn} className={LINK_CLASS}>
          Accedi
        </Link>
      </p>
    </AuthCard>
  )
}
