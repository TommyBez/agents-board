import { ThreadRoute } from '@/components/t-board/routes/thread-route'
import type { ThreadPageProps } from '@/components/t-board/routes/thread-route'
import { inboxPath } from '@/lib/spaces/routes'

export default function ThreadPage({ params, searchParams }: ThreadPageProps) {
  return <ThreadRoute base={params.then(({ space }) => inboxPath(space, 'snoozed'))} params={params} searchParams={searchParams} markRead />
}
