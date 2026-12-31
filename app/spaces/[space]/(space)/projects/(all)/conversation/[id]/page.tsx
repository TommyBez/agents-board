import { ThreadRoute } from '@/components/t-board/routes/thread-route'
import type { ThreadPageProps } from '@/components/t-board/routes/thread-route'
import { projectsPath } from '@/lib/spaces/routes'

export default function ThreadPage({ params, searchParams }: ThreadPageProps) {
  return <ThreadRoute base={params.then(({ space }) => projectsPath(space))} params={params} searchParams={searchParams} />
}
