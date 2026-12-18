'use client'

import { ErrorNote } from '@/components/ui/error-note'

export default function WorkspaceError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="flex min-w-0 flex-1 flex-col p-4 sm:p-6">
      <ErrorNote error="Qualcosa non ha funzionato." retry={retry} />
    </main>
  )
}
