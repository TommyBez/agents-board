'use client'

import { NavigationButton } from '@/components/t-board/panel-header'
import { ErrorNote } from '@/components/ui/error-note'

export default function WorkspaceError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <main className="flex min-w-0 flex-1 flex-col gap-3 p-4 sm:p-6">
      <NavigationButton />
      <ErrorNote error="Qualcosa non ha funzionato." retry={retry} />
    </main>
  )
}
