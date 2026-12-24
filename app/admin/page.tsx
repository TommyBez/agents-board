import type { Metadata } from 'next'
import { Suspense } from 'react'
import type { ReactNode } from 'react'

import { AccountMenu } from '@/components/account/account-menu'
import { ListSkeleton } from '@/components/account/skeletons'
import { ArchivedChannelList, MemberList } from '@/components/admin/admin-panels'
import { InviteRequests } from '@/components/admin/invite-requests'
import { InviteForm } from '@/components/spaces/invite'
import { archivedChannels, listMembers, pendingRequests } from '@/lib/admin'
import type { MemberRow } from '@/lib/admin'
import { restoreChannel } from '@/lib/channels/actions'
import { db } from '@/lib/db'
import { requireAdminUser } from '@/lib/session'
import type { SessionMember } from '@/lib/session'
import { invitingSpaces } from '@/lib/spaces/access'

import { changeAccess, rejectInviteRequest } from './actions'

export const metadata: Metadata = { title: 'Amministrazione — T-Board' }

interface SectionProps<Row> {
  id: string
  title: string
  rows: Promise<Row[]>
  counted?: boolean
  children: (rows: Row[]) => ReactNode | Promise<ReactNode>
}

const Count = async ({ rows }: { rows: Promise<unknown[]> }) => {
  const { length } = await rows
  return <span className="text-muted-foreground font-normal">({length})</span>
}

const Loaded = async <Row,>({ rows, children }: Pick<SectionProps<Row>, 'rows' | 'children'>) => await children(await rows)

const Section = <Row,>({ id, title, rows, counted = true, children }: SectionProps<Row>) => (
  <section aria-labelledby={id} className="flex flex-col gap-3">
    <h2 id={id} className="text-lg font-semibold">
      {title}{' '}
      {counted && (
        <Suspense fallback={null}>
          <Count rows={rows} />
        </Suspense>
      )}
    </h2>
    <Suspense fallback={<ListSkeleton />}>
      <Loaded rows={rows}>{children}</Loaded>
    </Suspense>
  </section>
)

const Members = async ({ gate, members }: { gate: Promise<SessionMember>; members: MemberRow[] }) => {
  const me = await gate
  return <MemberList viewerId={me.userId} members={members} changeAccess={changeAccess} />
}

export default function AdminPage() {
  const gate = requireAdminUser()
  const choices = gate.then(async ({ userId }) => await invitingSpaces(db, userId))
  return (
    <main className="bg-sidebar min-h-dvh px-4 py-8 md:py-12">
      <div className="bg-background mx-auto flex w-full max-w-3xl flex-col gap-8 rounded-lg p-6 shadow-sm md:p-8">
        <header className="flex flex-col gap-2">
          <h1 className="text-2xl font-semibold tracking-tight">Amministrazione</h1>
          <AccountMenu isAdmin current="admin" />
        </header>
        <Section id="requests-title" title="Richieste di invito" rows={gate.then(async () => await pendingRequests())}>
          {async (requests) => <InviteRequests requests={requests} choices={await choices} reject={rejectInviteRequest} />}
        </Section>
        <Section id="invite-title" title="Invita una persona" rows={choices} counted={false}>
          {(spaces) => (
            <div className="border-border rounded-md border p-4">
              <InviteForm choices={spaces} />
            </div>
          )}
        </Section>
        <Section id="members-title" title="Account" rows={gate.then(async () => await listMembers())}>
          {(members) => <Members gate={gate} members={members} />}
        </Section>
        <Section id="archived-title" title="Canali archiviati" rows={gate.then(async () => await archivedChannels())}>
          {(archived) => <ArchivedChannelList channels={archived} restore={restoreChannel} />}
        </Section>
      </div>
    </main>
  )
}
