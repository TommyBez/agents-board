import { Suspense } from 'react'

import { ThreadSkeleton } from '@/components/spaces/skeletons'
import { ThreadPanel } from '@/components/spaces/thread'
import { parseThreadQuery } from '@/lib/spaces/routes'

import { SpacePreview } from '../../preview'
import { spaceSession } from '../../space'

export const metadata = { title: 'Richiesta — T-Board' }

interface SharedThreadPageProps {
  params: Promise<{ space: string; thread: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default function SharedThreadPage({ params, searchParams }: SharedThreadPageProps) {
  const route = Promise.all([params, searchParams]).then(([{ space, thread }, query]) => ({
    path: space,
    thread,
    query: parseThreadQuery(query),
  }))
  return (
    <>
      <Suspense fallback={null}>
        {route.then(({ path, thread, query }) => query.preview && <SpacePreview path={path} thread={thread} />)}
      </Suspense>
      <Suspense fallback={<ThreadSkeleton />}>
        {route.then(({ path, thread, query }) => (
          <ThreadPanel path={path} id={thread} query={query} session={async () => await spaceSession(path, query.preview, thread)} />
        ))}
      </Suspense>
    </>
  )
}
