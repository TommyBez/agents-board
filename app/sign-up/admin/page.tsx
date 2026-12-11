import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { HOME_PATH } from '@/lib/channels/policy'
import { getSessionUser } from '@/lib/session'
import { AdminAccessRequestForm } from '@/components/onboarding/request-invite-form'
import { AuthCard, LINK_CLASS } from '@/components/onboarding/form-ui'

export const metadata: Metadata = { title: 'Accesso amministratore — Bacheca' }

export default async function AdminAccessPage() {
  if (await getSessionUser()) redirect(HOME_PATH)
  return (
    <AuthCard
      title="Accesso amministratore"
      subtitle="L’account amministratore si crea solo con un link inviato all’indirizzo email dell’amministratore: con quel link imposti la password."
    >
      <AdminAccessRequestForm />
      <p className="text-sm text-muted-foreground">
        Hai già creato l’account?{' '}
        <Link href="/sign-in" className={LINK_CLASS}>
          Accedi
        </Link>
      </p>
    </AuthCard>
  )
}
