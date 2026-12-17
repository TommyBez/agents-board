import { redirect } from 'next/navigation'
import { Suspense } from 'react'
import { Brand } from '@/components/brand'
import { SkeletonStatus } from '@/components/skeleton'
import { nextStep } from '@/lib/accounts/entry'
import { getSessionUser } from '@/lib/session'

async function Enter(): Promise<never> {
  redirect((await nextStep(await getSessionUser())).href)
}

export default function Home() {
  return (
    <main className="grid min-h-dvh place-items-center bg-sidebar">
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
