import type { Metadata } from 'next'
import type { ReactNode } from 'react'

import { InboxHeader } from '@/components/t-board/inbox'
import { ViewGrid } from '@/components/t-board/view-frame'

import { actors, directory } from '../../workspace'

export const metadata: Metadata = { title: 'In arrivo — T-Board' }

interface InboxLayoutProps {
  params: Promise<{ space: string }>
  children: ReactNode
}

export default function InboxLayout({ params, children }: InboxLayoutProps) {
  const space = params.then((value) => value.space)
  return (
    <ViewGrid header={<InboxHeader space={space} actors={space.then(actors)} directory={space.then(directory)} />}>{children}</ViewGrid>
  )
}
