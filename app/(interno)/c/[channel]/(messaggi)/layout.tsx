import { Suspense } from 'react'

import { ChannelPeople, ChannelSummary } from '@/components/t-board/channel-summary'
import { ChannelComposer } from '@/components/t-board/composer'
import { ComposerSkeleton, SummarySkeleton } from '@/components/t-board/skeletons'
import { ViewMain } from '@/components/t-board/view-frame'
import { RegionError } from '@/components/ui/region-error'

export default function MessagesLayout({ params, children, thread }: LayoutProps<'/c/[channel]'>) {
  const channel = params.then((value) => value.channel)
  return (
    <>
      <ViewMain>
        <div className="@container flex min-h-0 min-w-0 flex-1">
          <div className="relative flex min-w-0 flex-1 flex-col">
            {children}
            <Suspense fallback={<ComposerSkeleton />}>
              {channel.then((path) => (
                <ChannelComposer key={path} channel={path} />
              ))}
            </Suspense>
          </div>
          <aside
            aria-label="Riepilogo del canale"
            className="hidden w-[290px] shrink-0 flex-col gap-6 overflow-y-auto border-l bg-[#fbfcfe] px-5 py-6 2xl:w-[314px] @5xl:flex"
          >
            <section>
              <RegionError label="il riepilogo del canale">
                <Suspense fallback={<SummarySkeleton />}>
                  <ChannelSummary channel={channel} />
                </Suspense>
              </RegionError>
            </section>
            <Suspense fallback={null}>
              <ChannelPeople channel={channel} />
            </Suspense>
          </aside>
        </div>
      </ViewMain>
      {thread}
    </>
  )
}
