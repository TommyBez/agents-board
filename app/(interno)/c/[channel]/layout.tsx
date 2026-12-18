import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { ChannelHeader } from '@/components/t-board/channel-header'
import { ViewGrid } from '@/components/t-board/view-frame'

interface ChannelLayoutProps {
  params: Promise<{ channel: string }>
  children: ReactNode
}

export async function generateMetadata({ params }: Pick<ChannelLayoutProps, 'params'>): Promise<Metadata> {
  const { channel } = await params
  return { title: `#${channel} — T-Board` }
}

export default function ChannelLayout({ params, children }: ChannelLayoutProps) {
  const channel = params.then((value) => value.channel)
  return (
    <ViewGrid header={<ChannelHeader channel={channel} />}>{children}</ViewGrid>
  )
}
