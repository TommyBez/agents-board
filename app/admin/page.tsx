import type { Metadata } from 'next'
import { Suspense } from 'react'
import type { ReactNode } from 'react'

import { AccountMenu } from '@/components/account/account-menu'
import { ListSkeleton } from '@/components/account/skeletons'
import { ArchivedChannelList, InviteList, InviteRequests, MemberList } from '@/components/admin/admin-panels'
import { DirectInviteForm } from '@/components/admin/direct-invite-form'
import { archivedChannels, listInvites, listMembers, pendingRequests } from '@/lib/admin'
import type { MemberRow } from '@/lib/admin'
import { restoreChannel } from '@/lib/channels/actions'
import { requireAdminUser } from '@/lib/session'
import type { SessionMember } from '@/lib/session'

import {
  approveInviteRequest,
  changeAccess,
  rejectInviteRequest,
  resendInviteAction,
  revokeInviteAction,
  sendDirectInvite,
} from './actions'

export const metadata: Metadata = { title: 'Amministrazione — T-Board' }

interface SectionProps<Row> {
  id: string
  title: string
  anchor?: string
  rows: Promise<Row[]>
  counted?: boolean
  before?: ReactNode
  children: (rows: Row[]) => ReactNode
}

const Count = async ({ rows }: { rows: Promise<unknown[]> }) => {
  const { length } = await rows
  return <span className="text-muted-foreground font-normal">({length})</span>
}

const Loaded = async <Row,>({ rows, children }: Pick<SectionProps<Row>, 'rows' | 'children'>) => await children(await rows)

const Section = <Row,>({ id, title, anchor, rows, counted = true, before, children }: SectionProps<Row>) => (
  <section id={anchor} aria-labelledby={id} className="flex flex-col gap-3">
    <h2 id={id} className="text-lg font-semibold">
      {title}{' '}
      {counted && (
        <Suspense fallback={null}>
          <Count rows={rows} />
        </Suspense>
      )}
    </h2>
    {before}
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
  return (
    <main className="bg-sidebar min-h-dvh px-4 py-8 md:py-12">
      <div className="bg-background mx-auto flex w-full max-w-3xl flex-col gap-8 rounded-lg p-6 shadow-sm md:p-8">
        <header className="flex flex-col gap-2">
          <p className="text-muted-foreground font-mono text-xs">T-Board · amministrazione</p>
          <h1 className="text-2xl font-semibold tracking-tight">Amministrazione</h1>
          <AccountMenu isAdmin current="admin" />
        </header>
        <Section id="requests-title" title="Richieste di invito" rows={gate.then(async () => await pendingRequests())}>
          {(requests) => <InviteRequests requests={requests} approve={approveInviteRequest} reject={rejectInviteRequest} />}
        </Section>
        <Section
          id="invites-title"
          anchor="inviti"
          title="Inviti"
          rows={gate.then(async () => await listInvites())}
          counted={false}
          before={<DirectInviteForm send={sendDirectInvite} />}
        >
          {(invites) => <InviteList invites={invites} resend={resendInviteAction} revoke={revokeInviteAction} />}
        </Section>
        <Section id="members-title" title="Membri" rows={gate.then(async () => await listMembers())}>
          {(members) => <Members gate={gate} members={members} />}
        </Section>
        <Section id="archived-title" title="Canali archiviati" rows={gate.then(async () => await archivedChannels())}>
          {(archived) => <ArchivedChannelList channels={archived} restore={restoreChannel} />}
        </Section>
      </div>
    </main>
  )
}
