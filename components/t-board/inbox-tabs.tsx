'use client'

import { useSelectedLayoutSegments } from 'next/navigation'
import type { ReactNode } from 'react'

import { CONVERSATION } from '@/lib/spaces/routes'

import { FOLDERS, InboxTabsShell } from './inbox-tabs-shell'

export const InboxTabs = ({ space, unreadCount }: { space: string; unreadCount?: ReactNode }) => {
  const [folder, segment, id] = useSelectedLayoutSegments()
  const current = FOLDERS.find((item) => item.segment === folder)?.view
  return <InboxTabsShell space={space} current={current} open={segment === CONVERSATION ? id : undefined} unreadCount={unreadCount} />
}
