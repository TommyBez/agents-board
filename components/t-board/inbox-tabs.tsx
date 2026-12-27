'use client'

import { useSelectedLayoutSegments } from 'next/navigation'

import { CONVERSATION } from '@/lib/spaces/routes'

import { FOLDERS, InboxTabsShell } from './inbox-tabs-shell'

export const InboxTabs = ({ space }: { space: string }) => {
  const [folder, segment, id] = useSelectedLayoutSegments()
  const current = FOLDERS.find((item) => item.segment === folder)?.view
  return <InboxTabsShell space={space} current={current} open={segment === CONVERSATION ? id : undefined} />
}
