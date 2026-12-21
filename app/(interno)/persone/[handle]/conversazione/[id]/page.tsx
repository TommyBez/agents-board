import { ThreadRoute } from '@/components/t-board/routes/thread-route'
import type { ThreadPageProps } from '@/components/t-board/routes/thread-route'
import { personPath } from '@/lib/channels/routes'

import { decodedParam } from '../../../../workspace'

interface PersonThreadPageProps extends ThreadPageProps {
  params: Promise<{ handle: string; id: string }>
}

export default function ThreadPage({ params, searchParams }: PersonThreadPageProps) {
  return <ThreadRoute base={params.then(({ handle }) => personPath(decodedParam(handle)))} params={params} searchParams={searchParams} />
}
