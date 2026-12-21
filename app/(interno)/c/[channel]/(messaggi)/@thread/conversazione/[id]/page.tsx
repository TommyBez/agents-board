import { ThreadRoute } from '@/components/t-board/routes/thread-route'
import type { ThreadPageProps } from '@/components/t-board/routes/thread-route'
import { channelPath } from '@/lib/channels/routes'

interface ChannelThreadPageProps extends ThreadPageProps {
  params: Promise<{ channel: string; id: string }>
}

export default function ThreadPage({ params, searchParams }: ChannelThreadPageProps) {
  return <ThreadRoute base={params.then(({ channel }) => channelPath(channel))} params={params} searchParams={searchParams} />
}
