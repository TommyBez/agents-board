import 'server-only'
import { Suspense } from 'react'

import { channelTasks, decodedParam, followed, thread, threadFollowing, unread } from '@/app/(interno)/workspace'
import { ErrorNote } from '@/components/ui/error-note'
import { parseJump } from '@/lib/channels/routes'
import type { ThreadJump } from '@/lib/channels/routes'

import { ThreadSkeleton } from '../skeletons'
import { CloseLink } from '../thread-link'
import { MarkRead, ThreadPanel } from '../thread-panel'

interface ThreadPageProps extends PageProps<'/lavoro/conversazione/[id]'> {
  markRead?: boolean
}

export const ThreadPage = ({ params, searchParams, markRead = false }: ThreadPageProps) => (
  <section
    aria-label="Conversazione"
    className="bg-card z-10 col-start-1 row-span-2 row-start-1 flex min-h-0 min-w-0 flex-col border-l lg:col-start-2 lg:w-[clamp(390px,35vw,590px)]"
  >
    <Suspense fallback={<ThreadSkeleton />}>
      {Promise.all([params, searchParams]).then(([{ id: param }, query]) => {
        const id = decodedParam(param)
        const jump = parseJump(query)
        return (
          <Suspense fallback={<ThreadSkeleton close={<CloseLink pages={jump.pages} />} />}>
            <Thread key={`${id}:${jump.find ?? ''}:${jump.unread ?? ''}`} id={id} jump={jump} markRead={markRead} />
          </Suspense>
        )
      })}
    </Suspense>
  </section>
)

export const InboxThreadPage = (props: ThreadPageProps) => <ThreadPage {...props} markRead />

const Thread = async ({ id, jump, markRead }: { id: string; jump: ThreadJump; markRead: boolean }) => {
  const data = await thread(id, jump.all === true || jump.find !== undefined, jump.unread ?? '')
  if (!data) {
    return (
      <>
        <div className="panel-header gap-2 sm:px-4">
          <h2 className="min-w-0 flex-1 text-[16px] font-semibold tracking-tight">Conversazione</h2>
          <CloseLink />
        </div>
        <div className="p-5">
          <ErrorNote error="Conversazione non disponibile." />
        </div>
      </>
    )
  }
  const { root } = data
  return (
    <>
      <ThreadPanel
        id={id}
        data={data}
        jump={jump}
        tasks={channelTasks(root.channel)}
        following={threadFollowing(root.id)}
        channelFollowed={followed().then((channels) => channels.includes(root.channel))}
      />
      {markRead && <MarkRead id={id} unread={unread().then(({ ids, more }) => ids.includes(id) || more)} />}
    </>
  )
}
