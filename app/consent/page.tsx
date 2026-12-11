import type { Metadata } from 'next'
import { PlaceholderPage } from '@/components/placeholder-page'

export const metadata: Metadata = { title: 'Autorizza un agente — Bacheca' }

// Placeholder: the OAuth consent screen for MCP clients replaces this page.
export default function ConsentPage() {
  return <PlaceholderPage title="Autorizza un agente" description="La pagina di consenso per gli agenti esterni non è ancora disponibile." />
}
