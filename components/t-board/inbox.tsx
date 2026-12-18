import { Suspense } from 'react'
import { AlarmClock, CheckCheck, Search } from 'lucide-react'
import { HOME_CHANNEL } from '@/lib/channels/policy'
import { INBOX_LIMIT, type InboxRow as Row, type InboxView } from '@/lib/inbox/model'
import type { Directory, WorkspaceActor } from '@/lib/types'
import { PAGES } from './destinations'
import { Empty } from './empty'
import { InboxTabs } from './inbox-tabs'
import { InboxTabsShell } from './inbox-tabs-shell'
import { InboxRow } from './inbox-row'
import { PanelHeader } from './panel-header'
import { ROW_LIST } from './row-layout'
import { SearchButton } from './search'

interface InboxHeaderProps {
  actors: Promise<WorkspaceActor[]>
  directory: Promise<Directory>
}

export function InboxHeader({ actors, directory }: InboxHeaderProps) {
  return (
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
}

export function Inbox({ view, rows, more }: { view: InboxView; rows: Row[]; more: boolean }) {
  return (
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
            <Empty
              icon={view === 'snoozed' ? AlarmClock : CheckCheck}
              title={view === 'snoozed' ? 'Nessuna conversazione posticipata' : view === 'unread' ? 'Hai letto tutto' : 'Posta vuota'}
            />
          </div>
        )}
        {more && <p className="subtle pt-4 text-center">Mostrate le {INBOX_LIMIT} conversazioni più recenti</p>}
      </div>
    </div>
  )
}
