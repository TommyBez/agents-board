import 'server-only'
import { Suspense } from 'react'

import {
  channelTasks,
  decodedParam,
  directory,
  followed,
  previewing,
  thread,
  threadFollowing,
  threadUnread,
  viewerActor,
} from '@/app/spazi/[space]/workspace'
import { ErrorNote } from '@/components/ui/error-note'
import { boardDeployment } from '@/lib/board/connection'
import { pagedPath, parseJump } from '@/lib/spaces/routes'
import type { ThreadJump } from '@/lib/spaces/routes'
import { cn } from '@/lib/utils'

import { MarkRead } from '../mark-read'
import { CloseLink } from '../panel-header'
import { ThreadSkeleton } from '../skeletons'
import { ThreadPanel } from '../thread-panel'

export interface ThreadPageProps {
  params: Promise<{ space: string; id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

interface ThreadRouteProps extends ThreadPageProps {
  base: Promise<string>
  markRead?: boolean
}

export const ThreadRoute = ({ base, params, searchParams, markRead = false }: ThreadRouteProps) => (
  <section
    aria-label="Conversazione"
    className={cn(
      'bg-card z-10 col-start-1 row-span-2 row-start-1 flex min-h-0 min-w-0 flex-col border-l',
      'lg:col-start-2 lg:w-[clamp(390px,35vw,590px)]'
    )}
  >
    <Suspense fallback={<ThreadSkeleton />}>
      {Promise.all([base, params, searchParams]).then(([view, { space, id: param }, query]) => {
        const id = decodedParam(param)
        const jump = parseJump(query)
        return (
          <Suspense fallback={<ThreadSkeleton close={<CloseLink href={pagedPath(view, jump.pages)} />} />}>
            <Thread
              key={`${id}:${jump.find ?? ''}:${jump.unread ?? ''}`}
              space={space}
              base={view}
              id={id}
              jump={jump}
              markRead={markRead}
            />
          </Suspense>
        )
      })}
    </Suspense>
  </section>
)

interface ThreadProps {
  space: string
  base: string
  id: string
  jump: ThreadJump
  markRead: boolean
}

const Thread = async ({ space, base, id, jump, markRead }: ThreadProps) => {
  const [data, viewer, readOnly] = await Promise.all([
    thread(space, id, jump.all === true || jump.find !== undefined, jump.unread ?? '', jump.replies ?? 1),
    viewerActor(space),
    previewing(space),
  ])
  if (!data) {
    return <ThreadMissing base={base} />
  }
  const { root } = data
  return (
    <>
      <ThreadPanel
        base={base}
        id={id}
        data={data}
        jump={jump}
        directory={directory(space)}
        tasks={channelTasks(space, root.channel)}
        viewer={viewer}
        readOnly={readOnly}
        scheduledFiles={boardDeployment().scheduledFiles}
        following={threadFollowing(space, root.id)}
        channelFollowed={followed(space).then((channels) => channels.includes(root.channel))}
      />
      {markRead && !readOnly && <MarkRead id={id} unread={threadUnread(space, id)} />}
    </>
  )
}

const ThreadMissing = ({ base }: { base: string }) => (
  <>
    <div className="panel-header gap-2 sm:px-4">
      <h2 className="min-w-0 flex-1 text-[16px] font-semibold tracking-tight">Conversazione</h2>
      <CloseLink href={base} />
    </div>
    <div className="p-5">
      <ErrorNote error="Conversazione non disponibile." />
    </div>
  </>
)
