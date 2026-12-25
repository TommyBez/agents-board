import 'server-only'
import { Suspense } from 'react'

import { channelThreads } from '@/app/(interno)/workspace'

import { ChannelMessages } from '../channel-messages'
import { MessagesSkeleton } from '../skeletons'

interface Feed {
  channel: string
  pages: number
}

export const FeedStream = ({ feed }: { feed: Promise<Feed> }) => (
  <Suspense fallback={<MessagesSkeleton place="feed" className="min-h-0 flex-1 overflow-hidden" />}>
    <Messages feed={feed} />
  </Suspense>
)

const Messages = async ({ feed }: { feed: Promise<Feed> }) => {
  const { channel, pages } = await feed
  return <ChannelMessages channel={channel} page={await channelThreads(channel, pages)} pages={pages} />
}
