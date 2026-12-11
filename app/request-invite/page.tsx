import type { Metadata } from 'next'
import Link from 'next/link'
import { AuthCard, LINK_CLASS } from '@/components/onboarding/form-ui'
import { RequestInviteForm } from '@/components/onboarding/request-invite-form'

export const metadata: Metadata = { title: 'Richiedi un invito — Bacheca' }

export default function RequestInvitePage() {
  return (
    <AuthCard title="Richiedi un invito" subtitle="Bacheca è solo su invito. Lascia i tuoi dati: l’amministratore valuterà la richiesta.">
      <RequestInviteForm />
      <p className="text-sm text-muted-foreground">
        Hai già un account?{' '}
        <Link href="/sign-in" className={LINK_CLASS}>
          Accedi
        </Link>
      </p>
    </AuthCard>
  )
}
