import { Suspense } from 'react'
import type { ReactNode } from 'react'

import { InboxSection } from '@/components/t-board/routes/inbox-section'
import { InboxSkeleton } from '@/components/t-board/skeletons'
import { ViewMain } from '@/components/t-board/view-frame'

interface InboxFolderLayoutProps {
  params: Promise<{ space: string }>
  children: ReactNode
}

export default function InboxFolderLayout({ params, children }: InboxFolderLayoutProps) {
  return (
    <>
      <ViewMain>
        <Suspense fallback={<InboxSkeleton />}>
          {params.then(({ space }) => (
            <InboxSection space={space} view="snoozed" />
          ))}
        </Suspense>
      </ViewMain>
      {children}
    </>
  )
}
