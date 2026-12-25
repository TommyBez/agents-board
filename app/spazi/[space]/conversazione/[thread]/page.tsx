import { Suspense } from 'react'

import { ThreadSkeleton } from '@/components/spaces/skeletons'
import { ThreadPanel } from '@/components/spaces/thread'

import { SpacePreview } from '../../preview'
import { spaceRoute } from '../../space'

export const metadata = { title: 'Richiesta — T-Board' }

export default function SharedThreadPage(props: PageProps<'/spazi/[space]/conversazione/[thread]'>) {
  return (
    <>
      <SpacePreview {...props} />
      <Suspense fallback={<ThreadSkeleton />}>
        {spaceRoute(props).then(({ path, thread, query }) => (
          <ThreadPanel path={path} id={thread} query={query} />
        ))}
      </Suspense>
    </>
  )
}
