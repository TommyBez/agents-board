import type { Metadata } from 'next'

import { ChannelHeader } from '@/components/t-board/channel-header'
import { ViewGrid } from '@/components/t-board/view-frame'

export const generateMetadata = async ({ params }: LayoutProps<'/c/[channel]'>): Promise<Metadata> => {
  const { channel } = await params
  return { title: `#${channel} — T-Board` }
}

export default function ChannelLayout({ params, children }: LayoutProps<'/c/[channel]'>) {
  return <ViewGrid header={<ChannelHeader channel={params.then(({ channel }) => channel)} />}>{children}</ViewGrid>
}
