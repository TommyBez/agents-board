import type { Metadata } from 'next'

import { InboxHeader } from '@/components/t-board/inbox'
import { ViewGrid } from '@/components/t-board/view-frame'

export const metadata: Metadata = { title: 'In arrivo — T-Board' }

export default function InboxLayout({ children }: LayoutProps<'/posta'>) {
  return <ViewGrid header={<InboxHeader />}>{children}</ViewGrid>
}
