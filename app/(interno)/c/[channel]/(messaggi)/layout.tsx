import { Plus } from 'lucide-react'
import { Suspense } from 'react'
import type { ReactNode } from 'react'

import { Skeleton } from '@/components/skeleton'
import { ChannelFeed } from '@/components/t-board/channel-feed-frame'
import { ChannelPeopleSection } from '@/components/t-board/routes/channel-people-section'
import { ComposerSection } from '@/components/t-board/routes/composer-section'
import { SummarySection } from '@/components/t-board/routes/summary-section'
import { ComposerSkeleton, SummarySkeleton } from '@/components/t-board/skeletons'
import { NewTaskButton } from '@/components/t-board/task-composer'
import { ViewMain } from '@/components/t-board/view-frame'
import { RegionError } from '@/components/ui/region-error'
import { channelPath } from '@/lib/channels/routes'

import { channelTasks, directory } from '../../../workspace'

interface MessagesLayoutProps {
  params: Promise<{ channel: string }>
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
              {params.then(({ channel }) => (
                <ComposerSection channel={channel} />
              ))}
            </Suspense>
          }
          aside={
            <>
              <section>
                <div className="mb-4 flex items-center justify-between">
                  <h2 className="text-[15px] font-semibold tracking-tight">Lavoro nel canale</h2>
                  <Suspense fallback={<Skeleton className="size-7 rounded-lg" />}>
                    {params.then(({ channel }) => (
                      <NewTaskButton
                        seed={{ channel }}
                        directory={directory()}
                        base={channelPath(channel)}
                        tasks={channelTasks(channel)}
                        className="icon-btn size-7"
                        aria-label="Crea task nel canale"
                      >
                        <Plus />
                      </NewTaskButton>
                    ))}
                  </Suspense>
                </div>
                <RegionError label="il riepilogo del canale">
                  <Suspense fallback={<SummarySkeleton />}>
                    {params.then(({ channel }) => (
                      <SummarySection channel={channel} />
                    ))}
                  </Suspense>
                </RegionError>
              </section>
              <Suspense fallback={null}>
                {params.then(({ channel }) => (
                  <ChannelPeopleSection channel={channel} />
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
