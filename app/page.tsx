import { redirect } from 'next/navigation'
import { Suspense } from 'react'

import { Brand } from '@/components/brand'
import { SkeletonStatus } from '@/components/skeleton'
import { nextStep } from '@/lib/accounts/entry'
import { getSessionUser } from '@/lib/session'

const Enter = async (): Promise<never> => {
  const { href } = await nextStep(await getSessionUser())
  redirect(href)
}

export default function Home() {
  return (
    <main className="bg-sidebar grid min-h-dvh place-items-center">
      <Suspense
        fallback={
          <SkeletonStatus className="animate-pulse">
            <Brand />
          </SkeletonStatus>
        }
      >
        <Enter />
      </Suspense>
    </main>
  )
}
