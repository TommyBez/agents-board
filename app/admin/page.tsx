import type { Metadata } from 'next'
import { Suspense, type ReactNode } from 'react'
import { archivedChannels, listInvites, listMembers, pendingRequests, type MemberRow } from '@/lib/admin'
import { restoreChannel } from '@/lib/channels/actions'
import { requireAdminUser, type SessionMember } from '@/lib/session'
import {
  approveInviteRequest,
  changeAccess,
  rejectInviteRequest,
  resendInviteAction,
  revokeInviteAction,
  sendDirectInvite,
} from './actions'
import { AccountMenu } from '@/components/account/account-menu'
import { ListSkeleton } from '@/components/account/skeletons'
import { ArchivedChannelList, InviteList, InviteRequests, MemberList } from '@/components/admin/admin-panels'
import { DirectInviteForm } from '@/components/admin/direct-invite-form'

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

async function Count({ rows }: { rows: Promise<unknown[]> }) {
  return <span className="font-normal text-muted-foreground">({(await rows).length})</span>
}

async function Loaded<Row>({ rows, children }: Pick<SectionProps<Row>, 'rows' | 'children'>) {
  return children(await rows)
}

function Section<Row>({ id, title, anchor, rows, counted = true, before, children }: SectionProps<Row>) {
  return (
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
}

async function Members({ gate, members }: { gate: Promise<SessionMember>; members: MemberRow[] }) {
  const me = await gate
  return <MemberList viewerId={me.userId} members={members} changeAccess={changeAccess} />
}

export default function AdminPage() {
  const gate = requireAdminUser()
  return (
    <main className="min-h-dvh bg-sidebar px-4 py-8 md:py-12">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 rounded-lg bg-background p-6 shadow-sm md:p-8">
        <header className="flex flex-col gap-2">
          <p className="font-mono text-xs text-muted-foreground">T-Board · amministrazione</p>
          <h1 className="text-2xl font-semibold tracking-tight">Amministrazione</h1>
          <AccountMenu isAdmin current="admin" />
        </header>
        <Section id="requests-title" title="Richieste di invito" rows={gate.then(() => pendingRequests())}>
          {(requests) => <InviteRequests requests={requests} approve={approveInviteRequest} reject={rejectInviteRequest} />}
        </Section>
        <Section
          id="invites-title"
          anchor="inviti"
          title="Inviti"
          rows={gate.then(() => listInvites())}
          counted={false}
          before={<DirectInviteForm send={sendDirectInvite} />}
        >
          {(invites) => <InviteList invites={invites} resend={resendInviteAction} revoke={revokeInviteAction} />}
        </Section>
        <Section id="members-title" title="Membri" rows={gate.then(() => listMembers())}>
          {(members) => <Members gate={gate} members={members} />}
        </Section>
        <Section id="archived-title" title="Canali archiviati" rows={gate.then(() => archivedChannels())}>
          {(archived) => <ArchivedChannelList channels={archived} restore={restoreChannel} />}
        </Section>
      </div>
    </main>
  )
}
