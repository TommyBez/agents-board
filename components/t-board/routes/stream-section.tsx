import 'server-only'
import { Suspense } from 'react'

import { channelThreads, directory, previewing, viewerActor } from '@/app/spaces/[space]/workspace'
import { channelPath } from '@/lib/spaces/routes'

import { ChannelMessages } from '../channel-messages'
import { MessagesSkeleton } from '../skeletons'

interface Feed {
  space: string
  channel: string
  pages: number
}

export const FeedStream = ({ feed }: { feed: Promise<Feed> }) => (
  <Suspense fallback={<MessagesSkeleton place="feed" className="min-h-0 flex-1 overflow-hidden" />}>
    {feed.then((value) => (
      <StreamSection {...value} />
    ))}
  </Suspense>
)

const StreamSection = async ({ space, channel, pages }: Feed) => {
  const [page, viewer, readOnly] = await Promise.all([channelThreads(space, channel, pages), viewerActor(space), previewing(space)])
  return (
    <ChannelMessages
      channel={channel}
      page={page}
      pages={pages}
      directory={directory(space)}
      base={channelPath(space, channel)}
      viewer={viewer}
      readOnly={readOnly}
    />
  )
}
