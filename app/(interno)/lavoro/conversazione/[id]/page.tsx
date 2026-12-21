import { ThreadRoute } from '@/components/t-board/routes/thread-route'
import type { ThreadPageProps } from '@/components/t-board/routes/thread-route'
import { WORK_PATH } from '@/lib/channels/routes'

export default function ThreadPage({ params, searchParams }: ThreadPageProps) {
  return <ThreadRoute base={WORK_PATH} params={params} searchParams={searchParams} />
}
