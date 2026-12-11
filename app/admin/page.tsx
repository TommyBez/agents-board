import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { desc, eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { archivedChannel, profile, user } from '@/lib/db/schema'
import { isAdministrator } from '@/lib/admin'
import { getSessionUser } from '@/lib/session'
import { listInviteRequests, listInvites } from '@/lib/invites'
import { AccountMenu } from '@/components/onboarding/account-menu'
import { ArchivedChannelList, DirectInviteForm, InviteList, InviteRequests, MemberList } from '@/components/admin/admin-panels'

export const metadata: Metadata = { title: 'Amministrazione — Bacheca' }

export default async function AdminPage() {
  // Anyone but the administrator gets a plain 404: the page does not exist for them.
  const me = await getSessionUser()
  if (!me?.isAdmin) notFound()
  if (!me.onboarded) redirect('/onboarding')

  const [requests, invites, members, archived] = await Promise.all([
    listInviteRequests('pending'),
    listInvites(),
    db
      .select({
        id: user.id,
        email: user.email,
        name: user.name,
        banned: user.banned,
        emailVerified: user.emailVerified,
        createdAt: user.createdAt,
        handle: profile.handle,
      })
      .from(user)
      .leftJoin(profile, eq(profile.userId, user.id))
      .orderBy(desc(user.createdAt))
      .limit(500),
    db
      .select({ path: archivedChannel.path, archivedAt: archivedChannel.archivedAt, archivedBy: profile.handle })
      .from(archivedChannel)
      .leftJoin(profile, eq(profile.userId, archivedChannel.archivedBy))
      .orderBy(desc(archivedChannel.archivedAt)),
  ])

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
          <InviteRequests requests={requests.map((r) => ({ id: r.id, email: r.email, name: r.name, note: r.note, createdAt: r.createdAt.toISOString() }))} />
        </section>

        <section id="inviti" aria-labelledby="invites-title" className="flex flex-col gap-3">
          <h2 id="invites-title" className="text-lg font-semibold">
            Inviti
          </h2>
          <DirectInviteForm />
          <InviteList
            invites={invites.map((i) => ({
              id: i.id,
              email: i.email,
              status: i.status,
              createdAt: i.createdAt.toISOString(),
              expiresAt: i.expiresAt.toISOString(),
              usedAt: i.usedAt?.toISOString() ?? null,
              sent: i.sentAt !== null,
            }))}
          />
        </section>

        <section aria-labelledby="members-title" className="flex flex-col gap-3">
          <h2 id="members-title" className="text-lg font-semibold">
            Membri <span className="font-normal text-muted-foreground">({members.length})</span>
          </h2>
          <MemberList
            viewerId={me.userId}
            members={members.map((m) => ({
              id: m.id,
              email: m.email,
              name: m.name,
              handle: m.handle,
              role: isAdministrator(m) ? 'admin' : 'user',
              banned: Boolean(m.banned),
              emailVerified: m.emailVerified,
              createdAt: m.createdAt.toISOString(),
            }))}
          />
        </section>

        <section aria-labelledby="archived-title" className="flex flex-col gap-3">
          <h2 id="archived-title" className="text-lg font-semibold">
            Canali archiviati <span className="font-normal text-muted-foreground">({archived.length})</span>
          </h2>
          <p className="text-sm text-muted-foreground">Nascosti a persone e agenti: nessuno li legge o ci scrive finché non li ripristini.</p>
          <ArchivedChannelList channels={archived.map((c) => ({ path: c.path, archivedAt: c.archivedAt.toISOString(), archivedBy: c.archivedBy }))} />
        </section>
      </div>
    </main>
  )
}
