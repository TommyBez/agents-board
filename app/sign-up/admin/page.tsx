import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getSessionUser } from '@/lib/session'
import { AdminAccessRequestForm } from '@/components/auth-form'
import { AuthCard, LINK_CLASS } from '@/components/onboarding/form-ui'

export const metadata: Metadata = { title: 'Accesso amministratore — Bacheca' }

interface AdminAccessPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function AdminAccessPage({ searchParams }: AdminAccessPageProps) {
  if (await getSessionUser()) redirect('/c/generale')
  const { notice } = await searchParams
  return (
    <AuthCard
      title="Accesso amministratore"
      subtitle="L’account amministratore si attiva solo con un link inviato all’indirizzo email dell’amministratore: con quel link imposti la password."
    >
      {notice === 'reclaim' && (
        <p role="status" className="rounded-md bg-secondary px-3 py-2 text-sm leading-relaxed">
          Il link di conferma non basta per l’account amministratore: chiedi qui il link di accesso e imposta la password.
        </p>
      )}
      <AdminAccessRequestForm />
      <p className="text-sm text-muted-foreground">
        Hai già attivato l’account?{' '}
        <Link href="/sign-in" className={LINK_CLASS}>
          Accedi
        </Link>
      </p>
    </AuthCard>
  )
}
