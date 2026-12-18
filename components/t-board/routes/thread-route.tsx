import 'server-only'
import { Suspense } from 'react'
import { channelTasks, decodedParam, directory, followed, thread, threadFollowing, threadUnread, viewerActor } from '@/app/(interno)/workspace'
import { ErrorNote } from '@/components/ui/error-note'
import { RegionError } from '@/components/ui/region-error'
import { boardDeployment } from '@/lib/board/connection'
import { pagedPath, parseJump, type ThreadJump } from '@/lib/channels/routes'
import { cn } from '@/lib/utils'
import { MarkRead } from '../mark-read'
import { CloseLink } from '../panel-header'
import { ThreadSkeleton } from '../skeletons'
import { ThreadPanel } from '../thread-panel'

export interface ThreadPageProps {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

interface ThreadRouteProps extends ThreadPageProps {
  base: Promise<string> | string
  markRead?: boolean
}

export function ThreadRoute({ base, params, searchParams, markRead = false }: ThreadRouteProps) {
  return (
    <section
      aria-label="Conversazione"
      className={cn(
        'z-10 col-start-1 row-span-2 row-start-1 flex min-h-0 min-w-0 flex-col border-l bg-card',
        'lg:col-start-2 lg:w-[clamp(390px,35vw,590px)]',
      )}
    >
      <Suspense fallback={<ThreadSkeleton />}>
        {Promise.all([base, params, searchParams]).then(([view, { id: param }, query]) => {
          const id = decodedParam(param)
          const jump = parseJump(query)
          return (
            <Suspense fallback={<ThreadSkeleton close={<CloseLink href={pagedPath(view, jump.pages)} />} />}>
              <Thread key={`${id}:${jump.find ?? ''}:${jump.unread ?? ''}`} base={view} id={id} jump={jump} markRead={markRead} />
            </Suspense>
          )
        })}
      </Suspense>
    </section>
  )
}

interface ThreadProps {
  base: string
  id: string
  jump: ThreadJump
  markRead: boolean
}

async function Thread({ base, id, jump, markRead }: ThreadProps) {
  const [data, viewer] = await Promise.all([thread(id, Boolean(jump.all || jump.find), jump.unread ?? ''), viewerActor()])
  if (!data) return <ThreadMissing base={base} />
  const { root } = data
  return (
    <>
      <ThreadPanel
        base={base}
        id={id}
        data={data}
        jump={jump}
        directory={directory()}
        tasks={channelTasks(root.channel)}
        viewer={viewer}
        scheduledFiles={boardDeployment().scheduledFiles}
        following={threadFollowing(root.id)}
        channelFollowed={followed().then((channels) => channels.includes(root.channel))}
      />
      {markRead && (
        <RegionError>
          <Suspense fallback={null}>
            <MarkReadOnOpen id={id} />
          </Suspense>
        </RegionError>
      )}
    </>
  )
}

async function MarkReadOnOpen({ id }: { id: string }) {
  return <MarkRead id={id} unread={await threadUnread(id)} />
}

function ThreadMissing({ base }: { base: string }) {
  return (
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
}
