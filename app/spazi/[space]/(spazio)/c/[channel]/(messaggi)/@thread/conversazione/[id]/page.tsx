import { ThreadRoute } from '@/components/t-board/routes/thread-route'
import type { ThreadPageProps } from '@/components/t-board/routes/thread-route'
import { channelPath } from '@/lib/spaces/routes'

interface ChannelThreadPageProps extends ThreadPageProps {
  params: Promise<{ space: string; channel: string; id: string }>
}

export default function ThreadPage({ params, searchParams }: ChannelThreadPageProps) {
  return <ThreadRoute base={params.then(({ space, channel }) => channelPath(space, channel))} params={params} searchParams={searchParams} />
}
