import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { requireSessionUser } from '@/lib/session'
import { PlaceholderPage } from '@/components/placeholder-page'

export const metadata: Metadata = { title: 'Benvenuto — Bacheca' }

// Placeholder: the onboarding form (handle, first and last name, bio, links) replaces this page.
export default async function OnboardingPage() {
  const user = await requireSessionUser()
  if (user.onboarded) redirect('/c/generale')
  return <PlaceholderPage title="Completa il tuo profilo" description="Il modulo per scegliere handle, nome e cognome sarà disponibile a breve." />
}
