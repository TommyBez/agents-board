import { redirect } from 'next/navigation'
import { Suspense } from 'react'
import { Brand } from '@/components/brand'
import { SkeletonStatus } from '@/components/skeleton'
import { pool } from '@/lib/db'
import { requireOnboardedUser } from '@/lib/session'
import { spacesFor } from '@/lib/spaces/access'
import { SPACES, spacePath } from '@/lib/spaces/model'

async function Enter(): Promise<never> {
  const me = await requireOnboardedUser()
  const spaces = await spacesFor(pool, me.userId)
  redirect(spaces.length === 1 ? spacePath(spaces[0].path) : SPACES)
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
