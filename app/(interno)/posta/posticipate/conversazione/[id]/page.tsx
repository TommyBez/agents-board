import { ThreadRoute } from '@/components/t-board/routes/thread-route'
import type { ThreadPageProps } from '@/components/t-board/routes/thread-route'
import { INBOX_PATHS } from '@/lib/channels/routes'

export default function ThreadPage({ params, searchParams }: ThreadPageProps) {
  return <ThreadRoute base={INBOX_PATHS.snoozed} params={params} searchParams={searchParams} markRead />
}
