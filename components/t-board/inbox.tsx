import { AlarmClock, CheckCheck, Search } from 'lucide-react'
import { Suspense } from 'react'

import { HOME_CHANNEL } from '@/lib/channels/policy'
import type { InboxRow as Row } from '@/lib/inbox/board'
import { INBOX_LIMIT } from '@/lib/inbox/model'
import type { InboxView } from '@/lib/inbox/model'
import type { Directory, WorkspaceActor } from '@/lib/types'

import { PAGES } from './destinations'
import { Empty } from './empty'
import { InboxRow } from './inbox-row'
import { InboxTabs } from './inbox-tabs'
import { InboxTabsShell } from './inbox-tabs-shell'
import { PanelHeader } from './panel-header'
import { ROW_LIST } from './row-layout'
import { SearchButton } from './search'

interface InboxHeaderProps {
  actors: Promise<WorkspaceActor[]>
  directory: Promise<Directory>
}

export const InboxHeader = ({ actors, directory }: InboxHeaderProps) => (
  <>
    <PanelHeader {...PAGES.posta}>
      <SearchButton scope="" channel={HOME_CHANNEL} actors={actors} directory={directory} className="icon-btn ml-auto" aria-label="Cerca">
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

export const Inbox = ({ view, rows, more }: { view: InboxView; rows: Row[]; more: boolean }) => (
  <div className="scroll-pane">
    <div className="mx-auto max-w-[980px] px-4 py-5 sm:px-7">
      {rows.length > 0 ? (
        <div className={ROW_LIST}>
          {rows.map((row) => (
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
