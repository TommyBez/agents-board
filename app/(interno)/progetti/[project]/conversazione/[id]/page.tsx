import { ThreadRoute } from '@/components/t-board/routes/thread-route'
import type { ThreadPageProps } from '@/components/t-board/routes/thread-route'
import { projectPath } from '@/lib/channels/routes'

import { decodedParam } from '../../../../workspace'

interface ProjectThreadPageProps extends ThreadPageProps {
  params: Promise<{ project: string; id: string }>
}

export default function ThreadPage({ params, searchParams }: ProjectThreadPageProps) {
  return <ThreadRoute base={params.then(({ project }) => projectPath(decodedParam(project)))} params={params} searchParams={searchParams} />
}
