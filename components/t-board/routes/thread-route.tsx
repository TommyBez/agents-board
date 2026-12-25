import 'server-only'
import { Suspense } from 'react'

import { channelTasks, decodedParam, followed, thread, threadFollowing, threadUnread } from '@/app/(interno)/workspace'
import { ErrorNote } from '@/components/ui/error-note'
import { parseJump } from '@/lib/channels/routes'
import type { ThreadJump } from '@/lib/channels/routes'
import { cn } from '@/lib/utils'

import { MarkRead } from '../mark-read'
import { ThreadSkeleton } from '../skeletons'
import { CloseLink } from '../thread-link'
import { ThreadPanel } from '../thread-panel'

interface ThreadPageProps extends PageProps<'/lavoro/conversazione/[id]'> {
  markRead?: boolean
}

export const ThreadPage = ({ params, searchParams, markRead = false }: ThreadPageProps) => (
  <section
    aria-label="Conversazione"
    className={cn(
      'bg-card z-10 col-start-1 row-span-2 row-start-1 flex min-h-0 min-w-0 flex-col border-l',
      'lg:col-start-2 lg:w-[clamp(390px,35vw,590px)]'
    )}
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

interface ThreadProps {
  id: string
  jump: ThreadJump
  markRead: boolean
}

const Thread = async ({ id, jump, markRead }: ThreadProps) => {
  const data = await thread(id, jump.all === true || jump.find !== undefined, jump.unread ?? '')
  if (!data) {
    return <ThreadMissing />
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
      {markRead && <MarkRead id={id} unread={threadUnread(id)} />}
    </>
  )
}

const ThreadMissing = () => (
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
