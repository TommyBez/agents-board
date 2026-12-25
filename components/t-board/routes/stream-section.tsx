import 'server-only'
import { Suspense } from 'react'

import { channelThreads } from '@/app/(interno)/workspace'

import { ChannelMessages } from '../channel-messages'
import { MessagesSkeleton } from '../skeletons'

export const FeedStream = ({ feed }: { feed: Promise<{ channel: string; pages: number }> }) => (
  <Suspense fallback={<MessagesSkeleton place="feed" className="min-h-0 flex-1 overflow-hidden" />}>
    {feed.then(async ({ channel, pages }) => (
      <ChannelMessages channel={channel} page={await channelThreads(channel, pages)} pages={pages} />
    ))}
  </Suspense>
)
