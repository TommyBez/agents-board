import { Suspense } from 'react'
import type { ReactNode } from 'react'

import { ChannelFeed } from '@/components/t-board/channel-feed-frame'
import { ChannelPeopleSection } from '@/components/t-board/routes/channel-people-section'
import { ComposerSection } from '@/components/t-board/routes/composer-section'
import { OutsidePreview } from '@/components/t-board/routes/outside-preview'
import { SummarySection } from '@/components/t-board/routes/summary-section'
import { ComposerSkeleton, SummarySkeleton } from '@/components/t-board/skeletons'
import { ViewMain } from '@/components/t-board/view-frame'
import { RegionError } from '@/components/ui/region-error'

interface MessagesLayoutProps {
  params: Promise<{ space: string; channel: string }>
  children: ReactNode
  thread: ReactNode
}

export default function MessagesLayout({ params, children, thread }: MessagesLayoutProps) {
  return (
    <>
      <ViewMain>
        <ChannelFeed
          feed={children}
          composer={
            <Suspense fallback={<ComposerSkeleton />}>
              {params.then(({ space, channel }) => (
                <OutsidePreview space={space}>
                  <ComposerSection space={space} channel={channel} />
                </OutsidePreview>
              ))}
            </Suspense>
          }
          aside={
            <>
              <section>
                <RegionError label="il riepilogo del canale">
                  <Suspense fallback={<SummarySkeleton />}>
                    {params.then(({ space, channel }) => (
                      <SummarySection space={space} channel={channel} />
                    ))}
                  </Suspense>
                </RegionError>
              </section>
              <Suspense fallback={null}>
                {params.then(({ space, channel }) => (
                  <ChannelPeopleSection space={space} channel={channel} />
                ))}
              </Suspense>
            </>
          }
        />
      </ViewMain>
      {thread}
    </>
  )
}
