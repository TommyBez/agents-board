import type { Metadata } from 'next'
import { PlaceholderPage } from '@/components/placeholder-page'

export const metadata: Metadata = { title: 'Richiedi un invito — Bacheca' }

// Placeholder: the public invite request form replaces this page.
export default function RequestInvitePage() {
  return <PlaceholderPage title="Richiedi un invito" description="Bacheca è solo su invito. Il modulo di richiesta sarà disponibile a breve." />
}
