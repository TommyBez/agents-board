import 'server-only'
import { Suspense } from 'react'
import { channelThreads, directory, viewerActor } from '@/app/(interno)/workspace'
import { channelPath } from '@/lib/channels/routes'
import { ChannelMessages } from '../channel-messages'
import { MessagesSkeleton } from '../skeletons'

interface Feed {
  channel: string
  pages: number
}

export function FeedStream({ feed }: { feed: Promise<Feed> }) {
  return (
    <Suspense fallback={<MessagesSkeleton place="feed" className="min-h-0 flex-1 overflow-hidden" />}>
      {feed.then((value) => (
        <StreamSection {...value} />
      ))}
    </Suspense>
  )
}

async function StreamSection({ channel, pages }: Feed) {
  const [page, viewer] = await Promise.all([channelThreads(channel, pages), viewerActor()])
  return <ChannelMessages channel={channel} page={page} pages={pages} directory={directory()} base={channelPath(channel)} viewer={viewer} />
}
