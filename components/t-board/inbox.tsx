import 'server-only'
import { Search } from 'lucide-react'
import { Suspense } from 'react'

import { unread } from '@/app/spazi/[space]/workspace'
import { Skeleton } from '@/components/skeleton'
import { RegionError } from '@/components/ui/region-error'
import { HOME_CHANNEL } from '@/lib/channels/policy'
import type { InboxRow as Row, InboxView } from '@/lib/inbox/model'
import type { Directory, WorkspaceActor } from '@/lib/types'

import { PAGES } from './destinations'
import { InboxList } from './inbox-list'
import { InboxTabs } from './inbox-tabs'
import { InboxTabsShell } from './inbox-tabs-shell'
import { MarkAllReadButton } from './mark-all-read-button'
import { PanelHeader } from './panel-header'
import { SearchButton } from './search'

interface InboxHeaderProps {
  space: Promise<string>
  actors: Promise<WorkspaceActor[]>
  directory: Promise<Directory>
}

const InboxUnreadCount = async ({ space }: { space: string }) => {
  const summary = await unread(space)
  if (!summary.count) {
    return null
  }
  return (
    <span className="bg-primary min-w-5 rounded-md px-1.5 text-center text-xs leading-5 font-semibold text-white tabular-nums">
      {summary.count}
      {summary.more && '+'}
      <span className="sr-only"> non letti</span>
    </span>
  )
}

const InboxMarkAllRead = async ({ space }: { space: string }) => {
  const summary = await unread(space)
  if (!summary.count) {
    return null
  }
  return <MarkAllReadButton space={space} />
}

export const InboxHeader = ({ space, actors, directory }: InboxHeaderProps) => (
  <>
    <PanelHeader {...PAGES.posta}>
      <SearchButton scope="" channel={HOME_CHANNEL} actors={actors} directory={directory} className="icon-btn ml-auto" aria-label="Cerca">
        <Search />
      </SearchButton>
    </PanelHeader>
    <div className="mx-auto flex w-full max-w-[980px] flex-wrap items-center justify-between gap-2 px-4 pt-5 sm:px-7">
      <Suspense fallback={<Skeleton className="h-10 w-72 rounded-lg" />}>
        {space.then((slug) => (
          <>
            <Suspense fallback={<InboxTabsShell space={slug} />}>
              <InboxTabs
                space={slug}
                unreadCount={
                  <RegionError>
                    <Suspense fallback={null}>
                      <InboxUnreadCount space={slug} />
                    </Suspense>
                  </RegionError>
                }
              />
            </Suspense>
            <RegionError>
              <Suspense fallback={null}>
                <InboxMarkAllRead space={slug} />
              </Suspense>
            </RegionError>
          </>
        ))}
      </Suspense>
    </div>
  </>
)

export const Inbox = ({ view, rows, next, feed }: { view: InboxView; rows: Row[]; next: string | null; feed: string | null }) => (
  <InboxList view={view} rows={rows} next={next} feed={feed} />
)
