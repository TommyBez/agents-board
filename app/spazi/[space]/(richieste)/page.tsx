import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { Suspense } from 'react'
import { Eye } from 'lucide-react'
import { Fresh } from '@/components/fresh'
import { LiveRefresh } from '@/components/spaces/live-refresh'
import { Directory } from '@/components/spaces/people'
import { SkeletonForQuery } from '@/components/spaces/query'
import { Requests } from '@/components/spaces/requests'
import { DirectorySkeleton, FeedSkeleton, ThreadSkeleton } from '@/components/spaces/skeletons'
import { ThreadPanel } from '@/components/spaces/thread'
import { asBoardError, isStalePage } from '@/lib/board/errors'
import { MAX_CURSOR } from '@/lib/inputs'
import { requireOnboardedUser } from '@/lib/session'
import { isOpen } from '@/lib/spaces/access'
import { actorIn } from '@/lib/spaces/actor'
import { activity } from '@/lib/spaces/feed'
import { accessPath, parseSpaceView, returnTo, sharedThreadPath, spacePath, type SpaceLink } from '@/lib/spaces/routes'
import { sharedThread } from '@/lib/spaces/thread'
import { spaceViewer } from '@/lib/spaces/viewer'
import { spaceOf } from '../space'

export const metadata = { title: 'Richieste — T-Board' }
interface SpacePageProps {
  params: Promise<{ space: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default function SpacePage(props: SpacePageProps) {
  return (
    <Fresh>
      <Suspense
        fallback={<SkeletonForQuery feed={<FeedSkeleton />} thread={<ThreadSkeleton />} directory={<DirectorySkeleton />} />}
      >
        <SpaceContent {...props} />
      </Suspense>
    </Fresh>
  )
}

async function SpaceContent({ params, searchParams }: SpacePageProps) {
  const [{ space: path }, query] = await Promise.all([params, searchParams])
  const view = parseSpaceView(query)
  const target = returnTo(path, { thread: view.kind === 'thread' && view.thread })
  if (!target) notFound()
  const me = await requireOnboardedUser(target)
  const space = await spaceOf(me.userId, path)
  if (!space || !isOpen(space)) notFound()
  const actor = await actorIn(me, space)
  const viewer = spaceViewer(space, me, view.preview)
  const { preview } = viewer
  const { filters } = view
  const destination = (update: SpaceLink = {}) => spacePath(path, { preview, ...filters, ...update })
  const recover = () => redirect(destination({ before: '', expired: true }))
  function loadFeed() {
    return activity(actor, filters, viewer).catch((error) => {
      if (filters.before && (isStalePage(error) || asBoardError(error)?.status === 400)) return recover()
      throw error
    })
  }
  const content = async () => {
    if (view.kind === 'people') return <Directory space={space} viewer={viewer} people={await actor.people()} />
    if (view.kind === 'thread')
      return (
        <ThreadPanel
          id={view.thread}
          actor={actor}
          viewer={viewer}
          thread={sharedThread(actor, viewer, view.thread, view.after)}
          back={destination()}
          discuss={view.internal}
          fromInside={view.fromInside}
        />
      )
    if (filters.before.length > MAX_CURSOR) recover()
    return (
      <Requests
        space={space}
        viewer={viewer}
        people={actor.people()}
        feed={loadFeed()}
        destination={destination}
        threadPath={(id) => sharedThreadPath(path, id, { preview, ...filters })}
        filters={filters}
        view={view}
      />
    )
  }
  return (
    <LiveRefresh space={path}>
      {preview && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#222c50] px-4 py-3 text-sm text-white">
          <span className="flex items-center gap-2">
            <Eye size={16} />
            Anteprima cliente · sola lettura
          </span>
          <Link className="font-semibold underline" href={accessPath(path)}>
            Torna agli accessi
          </Link>
        </div>
      )}
      {await content()}
    </LiveRefresh>
  )
}
