import type { Metadata } from 'next'
import { requireAdminUser } from '@/lib/session'
import { PlaceholderPage } from '@/components/placeholder-page'

export const metadata: Metadata = { title: 'Inviti — Bacheca' }

// Placeholder: the admin view of invite requests and invites replaces this page.
export default async function AdminInvitesPage() {
  await requireAdminUser()
  return <PlaceholderPage title="Inviti" description="La gestione di richieste e inviti sarà disponibile a breve." />
}
