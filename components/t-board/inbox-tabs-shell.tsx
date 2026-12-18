import Link from 'next/link'
import { INBOX_PATHS, threadIn } from '@/lib/channels/routes'
import type { InboxView } from '@/lib/inbox/model'

export const FOLDERS = [
  { view: 'all', segment: '(tutte)', title: 'Tutti' },
  { view: 'unread', segment: 'da-leggere', title: 'Da leggere' },
  { view: 'snoozed', segment: 'posticipate', title: 'Posticipati' },
] as const satisfies { view: InboxView; segment: string; title: string }[]

export function InboxTabsShell({ current, open }: { current?: InboxView; open?: string }) {
  return (
    <nav className="inline-flex rounded-lg bg-muted p-1" aria-label="Filtra posta">
      {FOLDERS.map(({ view, title }) => (
        <Link
          key={view}
          href={open ? threadIn(INBOX_PATHS[view], open) : INBOX_PATHS[view]}
          scroll={false}
          className="filter-btn"
          aria-current={view === current ? 'page' : undefined}
        >
          {title}
        </Link>
      ))}
    </nav>
  )
}
