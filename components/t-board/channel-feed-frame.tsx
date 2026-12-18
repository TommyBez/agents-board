import type { ReactNode } from 'react'

interface ChannelFeedProps {
  feed: ReactNode
  composer: ReactNode
  aside: ReactNode
}

export function ChannelFeed({ feed, composer, aside }: ChannelFeedProps) {
  return (
    <div className="@container flex min-h-0 min-w-0 flex-1">
      <div className="relative flex min-w-0 flex-1 flex-col">
        {feed}
        {composer}
      </div>
      <aside
        aria-label="Riepilogo del canale"
        className="hidden w-[290px] shrink-0 flex-col gap-6 overflow-y-auto border-l bg-[#fbfcfe] px-5 py-6 2xl:w-[314px] @5xl:flex"
      >
        {aside}
      </aside>
    </div>
  )
}
