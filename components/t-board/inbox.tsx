import 'server-only'
import { AlarmClock, CheckCheck, Search } from 'lucide-react'
import { Suspense } from 'react'
import type { ReactNode } from 'react'

import { inbox } from '@/app/(interno)/workspace'
import type { InboxRow as Row } from '@/lib/inbox/board'
import { INBOX_LIMIT } from '@/lib/inbox/model'
import type { InboxView } from '@/lib/inbox/model'

import { PAGES } from './destinations'
import { Empty } from './empty'
import { InboxRow } from './inbox-row'
import { InboxTabs } from './inbox-tabs'
import { InboxTabsShell } from './inbox-tabs-shell'
import { PanelHeader } from './panel-header'
import { ROW_LIST } from './row-layout'
import { SearchButton } from './search'
import { InboxSkeleton } from './skeletons'
import { ViewMain } from './view-frame'

export const InboxHeader = () => (
  <>
    <PanelHeader {...PAGES.posta}>
      <SearchButton className="icon-btn ml-auto" aria-label="Cerca">
        <Search />
      </SearchButton>
    </PanelHeader>
    <div className="mx-auto w-full max-w-[980px] px-4 pt-5 sm:px-7">
      <Suspense fallback={<InboxTabsShell />}>
        <InboxTabs />
      </Suspense>
    </div>
  </>
)

const EMPTY_TITLES: Record<InboxView, string> = {
  all: 'Posta vuota',
  unread: 'Hai letto tutto',
  snoozed: 'Nessuna conversazione posticipata',
}

const Inbox = async ({ view }: { view: InboxView }) => {
  const { items, more } = await inbox(view)
  return (
    <div className="scroll-pane">
      <div className="mx-auto max-w-[980px] px-4 py-5 sm:px-7">
        {items.length > 0 ? (
          <div className={ROW_LIST}>
            {items.map((row) => (
              <InboxRow key={row.id} row={row} view={view} />
            ))}
          </div>
        ) : (
          <div className="pt-[12vh]">
            <Empty icon={view === 'snoozed' ? AlarmClock : CheckCheck} title={EMPTY_TITLES[view]} />
          </div>
        )}
        {more && <p className="subtle pt-4 text-center">Mostrate le {INBOX_LIMIT} conversazioni più recenti</p>}
      </div>
    </div>
  )
}

export const inboxFolder = (view: InboxView) => {
  const InboxFolder = ({ children }: { children: ReactNode }) => (
    <>
      <ViewMain>
        <Suspense fallback={<InboxSkeleton />}>
          <Inbox view={view} />
        </Suspense>
      </ViewMain>
      {children}
    </>
  )
  return InboxFolder
}
