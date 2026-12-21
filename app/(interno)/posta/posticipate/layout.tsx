import { Suspense } from 'react'
import type { ReactNode } from 'react'

import { InboxSection } from '@/components/t-board/routes/inbox-section'
import { InboxSkeleton } from '@/components/t-board/skeletons'
import { ViewMain } from '@/components/t-board/view-frame'

export default function InboxFolderLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <ViewMain>
        <Suspense fallback={<InboxSkeleton />}>
          <InboxSection view="snoozed" />
        </Suspense>
      </ViewMain>
      {children}
    </>
  )
}
