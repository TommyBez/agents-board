import { Suspense } from 'react'

import { Requests } from '@/components/spaces/requests'
import { FeedSkeleton } from '@/components/spaces/skeletons'

import { SpacePreview } from './preview'
import { spaceRoute } from './space'

export const metadata = { title: 'Richieste — T-Board' }

export default function RequestsPage(props: PageProps<'/spazi/[space]'>) {
  return (
    <>
      <SpacePreview {...props} />
      <Suspense fallback={<FeedSkeleton />}>
        {spaceRoute(props).then(({ path, query }) => (
          <Suspense key={JSON.stringify([query.preview, query.filters])} fallback={<FeedSkeleton />}>
            <Requests path={path} query={query} />
          </Suspense>
        ))}
      </Suspense>
    </>
  )
}
