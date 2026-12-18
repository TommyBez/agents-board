import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { InboxHeader } from '@/components/t-board/inbox'
import { ViewGrid } from '@/components/t-board/view-frame'
import { actors, directory } from '../workspace'

export const metadata: Metadata = { title: 'In arrivo — T-Board' }

export default function InboxLayout({ children }: { children: ReactNode }) {
  return (
    <ViewGrid header={<InboxHeader actors={actors()} directory={directory()} />}>{children}</ViewGrid>
  )
}
