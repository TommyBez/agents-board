import { ThreadRoute } from '@/components/t-board/routes/thread-route'
import type { ThreadPageProps } from '@/components/t-board/routes/thread-route'
import { projectPath } from '@/lib/channels/routes'
import { INTERNAL } from '@/lib/spaces/identity'

import { decodedParam } from '../../../../workspace'

interface ProjectThreadPageProps extends ThreadPageProps {
  params: Promise<{ project: string; id: string }>
}

export default function ThreadPage({ params, searchParams }: ProjectThreadPageProps) {
  return (
    <ThreadRoute
      base={params.then(({ project }) => projectPath(INTERNAL, decodedParam(project)))}
      params={params}
      searchParams={searchParams}
    />
  )
}
