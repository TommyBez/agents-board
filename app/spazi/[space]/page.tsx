import { redirect } from 'next/navigation'
import { Suspense } from 'react'

import { Requests } from '@/components/spaces/requests'
import { FeedSkeleton } from '@/components/spaces/skeletons'
import { asBoardError, isStalePage } from '@/lib/board/errors'
import { MAX_CURSOR } from '@/lib/inputs'
import { activity } from '@/lib/spaces/feed'
import { parseRequestsQuery, sharedThreadPath, spacePath } from '@/lib/spaces/routes'
import type { RequestsQuery, SpaceLink } from '@/lib/spaces/routes'

import { SpacePreview } from './preview'
import { spaceSession } from './space'

export const metadata = { title: 'Richieste — T-Board' }

interface RequestsPageProps {
  params: Promise<{ space: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default function RequestsPage({ params, searchParams }: RequestsPageProps) {
  const route = Promise.all([params, searchParams]).then(([{ space }, query]) => ({ path: space, query: parseRequestsQuery(query) }))
  return (
    <>
      <Suspense fallback={null}>{route.then(({ path, query }) => query.preview && <SpacePreview path={path} thread="" />)}</Suspense>
      <Suspense fallback={<FeedSkeleton />}>
        {route.then(({ path, query }) => (
          <Suspense key={JSON.stringify([query.preview, query.filters])} fallback={<FeedSkeleton />}>
            <RequestsSection path={path} query={query} />
          </Suspense>
        ))}
      </Suspense>
    </>
  )
}

const RequestsSection = async ({ path, query }: { path: string; query: RequestsQuery }) => {
  const { preview, filters } = query
  const { space, actor, viewer } = await spaceSession(path, preview, '')
  const destination = (update: SpaceLink = {}) => spacePath(path, { preview: viewer.preview, ...filters, ...update })
  const recover = () => redirect(destination({ before: '', expired: true }))
  if (filters.before.length > MAX_CURSOR) {
    recover()
  }
  const readFeed = async () => {
    try {
      return await activity(actor, filters, viewer)
    } catch (error) {
      if (filters.before && (isStalePage(error) || asBoardError(error)?.status === 400)) {
        return recover()
      }
      throw error
    }
  }
  return (
    <Requests
      space={space}
      viewer={viewer}
      people={actor.people()}
      feed={readFeed()}
      destination={destination}
      threadPath={(id) => sharedThreadPath(path, id, { preview: viewer.preview, ...filters })}
      query={query}
    />
  )
}
