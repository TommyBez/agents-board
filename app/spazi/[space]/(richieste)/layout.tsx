import { Suspense, type ReactNode } from 'react'
import { PerQuery } from '@/components/spaces/query'
import { FeedSkeleton } from '@/components/spaces/skeletons'

export default function RequestsLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<FeedSkeleton />}>
      <PerQuery>{children}</PerQuery>
    </Suspense>
  )
}
