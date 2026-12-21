'use client'

import { useSelectedLayoutSegments } from 'next/navigation'

import { THREAD_SEGMENT } from '@/lib/channels/routes'

import { FOLDERS, InboxTabsShell } from './inbox-tabs-shell'

export const InboxTabs = () => {
  const [folder, segment, id] = useSelectedLayoutSegments()
  const current = FOLDERS.find((item) => item.segment === folder)?.view
  return <InboxTabsShell current={current} open={segment === THREAD_SEGMENT ? id : undefined} />
}
