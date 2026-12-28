import Link from 'next/link'
import type { ReactNode } from 'react'

import type { InboxView } from '@/lib/inbox/model'
import { inboxPath, threadIn } from '@/lib/spaces/routes'

export const FOLDERS = [
  { view: 'all', segment: '(tutte)', title: 'Tutti' },
  { view: 'unread', segment: 'da-leggere', title: 'Da leggere' },
  { view: 'snoozed', segment: 'posticipate', title: 'Posticipati' },
] as const satisfies { view: InboxView; segment: string; title: string }[]

interface InboxTabsShellProps {
  space: string
  current?: InboxView
  open?: string
  unreadCount?: ReactNode
}

export const InboxTabsShell = ({ space, current, open, unreadCount }: InboxTabsShellProps) => (
  <nav className="bg-muted inline-flex rounded-lg p-1" aria-label="Filtra posta">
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
