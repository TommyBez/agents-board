import { ThreadRoute } from '@/components/t-board/routes/thread-route'
import type { ThreadPageProps } from '@/components/t-board/routes/thread-route'
import { PROJECTS_PATH } from '@/lib/channels/routes'

export default function ThreadPage({ params, searchParams }: ThreadPageProps) {
  return <ThreadRoute base={PROJECTS_PATH} params={params} searchParams={searchParams} />
}
