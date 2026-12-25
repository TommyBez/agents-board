'use client'

import Link from 'next/link'
import { Suspense } from 'react'

import { INBOX_PATHS, threadIn } from '@/lib/channels/routes'

import { useOpenThread, useView } from './thread-link'

const FOLDERS = [
  { path: INBOX_PATHS.all, title: 'Tutti' },
  { path: INBOX_PATHS.unread, title: 'Da leggere' },
  { path: INBOX_PATHS.snoozed, title: 'Posticipati' },
]

const Folders = ({ view, open }: { view?: string; open?: string }) => (
  <nav className="bg-muted inline-flex rounded-lg p-1" aria-label="Filtra posta">
    {FOLDERS.map(({ path, title }) => (
      <Link
        key={path}
        href={open === undefined ? path : threadIn(path, open)}
        scroll={false}
        className="filter-btn"
        aria-current={path === view ? 'page' : undefined}
      >
        {title}
      </Link>
    ))}
  </nav>
)

const CurrentFolders = () => <Folders view={useView()} open={useOpenThread()} />

export const InboxTabs = () => (
  <Suspense fallback={<Folders />}>
    <CurrentFolders />
  </Suspense>
)
