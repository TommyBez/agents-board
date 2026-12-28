import { Suspense } from 'react'
import type { ReactNode } from 'react'

import { ComposerSection } from '@/components/t-board/routes/composer-section'
import { OutsidePreview } from '@/components/t-board/routes/outside-preview'
import { ComposerSkeleton } from '@/components/t-board/skeletons'
import { ViewMain } from '@/components/t-board/view-frame'

interface MessagesLayoutProps {
  params: Promise<{ space: string; channel: string }>
  children: ReactNode
  thread: ReactNode
}

export default function MessagesLayout({ params, children, thread }: MessagesLayoutProps) {
  return (
    <>
      <ViewMain>
        <div className="@container relative flex min-h-0 min-w-0 flex-1 flex-col">
          {children}
          <Suspense fallback={<ComposerSkeleton />}>
            {params.then(({ space, channel }) => (
              <OutsidePreview space={space}>
                <ComposerSection space={space} channel={channel} />
              </OutsidePreview>
            ))}
          </Suspense>
        </div>
      </ViewMain>
      {thread}
    </>
  )
}
