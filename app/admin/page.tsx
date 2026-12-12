import type { Metadata } from 'next'
import { restoreChannel } from '@/lib/channels/actions'
import { requireAdminUser } from '@/lib/session'
import { archivedChannels, listInvites, listMembers, pendingRequests } from './data'
import {
  approveInviteRequest,
  changeMemberAccess,
  rejectInviteRequest,
  resendInviteAction,
  revokeInviteAction,
  sendDirectInvite,
} from './actions'
import { AccountMenu } from '@/components/account/account-menu'
import { ArchivedChannelList, DirectInviteForm, InviteList, InviteRequests, MemberList } from '@/components/admin/admin-panels'

export const metadata: Metadata = { title: 'Amministrazione — Bacheca' }

export default async function AdminPage() {
  const me = await requireAdminUser()

  const [requests, invites, members, archived] = await Promise.all([pendingRequests(), listInvites(), listMembers(), archivedChannels()])

  return (
    <main className="min-h-dvh bg-sidebar px-4 py-8 md:py-12">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 rounded-lg bg-background p-6 shadow-sm md:p-8">
        <header className="flex flex-col gap-2">
          <p className="font-mono text-xs text-muted-foreground">Bacheca · amministrazione</p>
          <h1 className="text-2xl font-semibold tracking-tight">Amministrazione</h1>
          <AccountMenu isAdmin current="admin" />
        </header>

        <section aria-labelledby="requests-title" className="flex flex-col gap-3">
          <h2 id="requests-title" className="text-lg font-semibold">
            Richieste di invito <span className="font-normal text-muted-foreground">({requests.length})</span>
          </h2>
          <InviteRequests requests={requests} approve={approveInviteRequest} reject={rejectInviteRequest} />
        </section>

        <section id="inviti" aria-labelledby="invites-title" className="flex flex-col gap-3">
          <h2 id="invites-title" className="text-lg font-semibold">
            Inviti
          </h2>
          <DirectInviteForm send={sendDirectInvite} />
          <InviteList invites={invites} resend={resendInviteAction} revoke={revokeInviteAction} />
        </section>

        <section aria-labelledby="members-title" className="flex flex-col gap-3">
          <h2 id="members-title" className="text-lg font-semibold">
            Membri <span className="font-normal text-muted-foreground">({members.length})</span>
          </h2>
          <MemberList viewerId={me.userId} members={members} changeAccess={changeMemberAccess} />
        </section>

        <section aria-labelledby="archived-title" className="flex flex-col gap-3">
          <h2 id="archived-title" className="text-lg font-semibold">
            Canali archiviati <span className="font-normal text-muted-foreground">({archived.length})</span>
          </h2>
          <ArchivedChannelList channels={archived} restore={restoreChannel} />
        </section>
      </div>
    </main>
  )
}
