'use client'

import { MessagePage } from '@/components/t-board/panel-header'
import { ErrorNote } from '@/components/ui/error-note'

export default function WorkspaceError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <MessagePage>
      <ErrorNote error="Qualcosa non ha funzionato." retry={retry} />
    </MessagePage>
  )
}
