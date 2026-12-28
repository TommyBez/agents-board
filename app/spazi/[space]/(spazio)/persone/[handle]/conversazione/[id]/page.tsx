import { ThreadRoute } from '@/components/t-board/routes/thread-route'
import type { ThreadPageProps } from '@/components/t-board/routes/thread-route'
import { personPath } from '@/lib/spaces/routes'

import { decodedParam } from '../../../../../workspace'

interface PersonThreadPageProps extends ThreadPageProps {
  params: Promise<{ space: string; handle: string; id: string }>
}

export default function ThreadPage({ params, searchParams }: PersonThreadPageProps) {
  return (
    <ThreadRoute
      base={params.then(({ space, handle }) => personPath(space, decodedParam(handle)))}
      params={params}
      searchParams={searchParams}
    />
  )
}
