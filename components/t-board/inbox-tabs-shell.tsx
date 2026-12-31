import Link from 'next/link'
import type { ReactNode } from 'react'

import type { InboxView } from '@/lib/inbox/model'
import { inboxPath, threadIn } from '@/lib/spaces/routes'

export const FOLDERS = [
  { view: 'all', segment: '(all)', title: 'All' },
  { view: 'unread', segment: 'unread', title: 'Unread' },
  { view: 'snoozed', segment: 'snoozed', title: 'Snoozed' },
] as const satisfies { view: InboxView; segment: string; title: string }[]

interface InboxTabsShellProps {
  space: string
  current?: InboxView
  open?: string
  unreadCount?: ReactNode
}

export const InboxTabsShell = ({ space, current, open, unreadCount }: InboxTabsShellProps) => (
  <nav className="bg-muted inline-flex rounded-lg p-1" aria-label="Filter inbox">
    {FOLDERS.map(({ view, title }) => (
      <Link
        key={view}
        href={open === undefined ? inboxPath(space, view) : threadIn(inboxPath(space, view), open)}
        scroll={false}
        className="filter-btn"
        aria-current={view === current ? 'page' : undefined}
      >
        {title}
        {view === 'unread' && unreadCount}
      </Link>
    ))}
  </nav>
)
