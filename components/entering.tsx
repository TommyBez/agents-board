import { Suspense } from 'react'
import type { ReactNode } from 'react'

import { Brand } from './brand'
import { SkeletonStatus } from './skeleton'

export const Entering = ({ children }: { children: ReactNode }) => (
  <main className="bg-sidebar grid min-h-dvh place-items-center">
    <Suspense
      fallback={
        <SkeletonStatus className="animate-pulse">
          <Brand />
        </SkeletonStatus>
      }
    >
      {children}
    </Suspense>
  </main>
)
