import { ArrowRight, CheckCircle2, ChevronRight, CirclePlus, LockKeyhole, UsersRound } from 'lucide-react'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'

import { AuthCard, PRIMARY_BUTTON } from '@/components/account/form-ui'
import { SkeletonStatus } from '@/components/skeleton'
import { Frame } from '@/components/spaces/frame'
import { FrameHeader } from '@/components/spaces/header'
import { SPACE_ROW } from '@/components/spaces/layouts'
import { body, heading, link, Panel, subheading } from '@/components/spaces/panel'
import { Empty, Rows } from '@/components/spaces/rows'
import { RequestRowsSkeleton, SpacesSkeleton } from '@/components/spaces/skeletons'
import { SpaceDraftForm } from '@/components/spaces/space-draft-form'
import { ActionForm } from '@/components/ui/action-form'
import { nextStep } from '@/lib/accounts/entry'
import { invitePath } from '@/lib/accounts/routes'
import { spaceEntry } from '@/lib/channels/routes'
import { formatDate } from '@/lib/dates'
import { pool } from '@/lib/db'
import { getSessionUser } from '@/lib/session'
import type { SessionMember } from '@/lib/session'
import { reachableSpaces } from '@/lib/spaces/access'
import { acceptInvite } from '@/lib/spaces/actions'
import { teamOverview } from '@/lib/spaces/feed'
import { isShared } from '@/lib/spaces/identity'
import { invitationFor, pendingInvitations } from '@/lib/spaces/invitations'
import type { SpaceInvitation } from '@/lib/spaces/invitations'
import { sideTitle, spaceState, spaceTitle } from '@/lib/spaces/model'
import type { Space } from '@/lib/spaces/model'
import { ACCEPT_PARAM, spacePath } from '@/lib/spaces/routes'
import { cn } from '@/lib/utils'

export const metadata = { title: 'Spazi — T-Board', referrer: 'no-referrer' as const }

const Invite = async ({ token, userId, email }: { token: string; userId: string; email: string }) => {
  const invite = await invitationFor(token, userId)
  if (!invite) {
    return (
      <AuthCard title="Invito non disponibile" subtitle="Controlla l’account o chiedi un nuovo invito.">
        <Link className={link} href="/">
          Torna a T-Board
        </Link>
      </AuthCard>
    )
  }
  if (invite.accepted) {
    redirect(spacePath(invite.path))
  }
  return (
    <AuthCard title={invite.name} subtitle={`${invite.inviter} ti invita a collaborare.`}>
      <ConfirmInvitation invite={invite} email={email} />
    </AuthCard>
  )
}

const ConfirmInvitation = ({ invite, email }: { invite: SpaceInvitation; email: string }) => (
  <div className="space-y-4 text-[15px] leading-relaxed">
    <p className="font-semibold">{invite.purpose}</p>
    <div className="bg-sidebar rounded-xl p-4 text-sm">
      <p className="mb-2 flex items-center gap-2 font-semibold">
        <UsersRound size={17} aria-hidden /> Accesso condiviso
      </p>
      <p>Messaggi, cronologia e file sono visibili a tutte le persone e agli agenti autorizzati.</p>
      <p className="mt-2 font-medium">{invite.canConnect ? 'Puoi scrivere e collegare agenti.' : 'Puoi scrivere di persona.'}</p>
    </div>
    <p className="flex items-start gap-2 text-sm wrap-anywhere">
      <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-700" aria-hidden />
      {email} · {sideTitle(invite.side, invite.name)}
    </p>
    <ActionForm action={acceptInvite.bind(null, { invitation: invite.id })} className="flex flex-col">
      <button type="submit" className={PRIMARY_BUTTON}>
        Accetta e continua <ArrowRight />
      </button>
    </ActionForm>
    <p className="text-muted-foreground text-xs">Scade il {formatDate(invite.expiresAt)}</p>
  </div>
)

const Invitations = ({ pending, email }: { pending: SpaceInvitation[]; email: string }) => (
  <section className="space-y-3">
    {pending.map((invite) => (
      <details key={invite.id} open={pending.length === 1} className="rounded-xl border bg-white p-4 text-sm">
        <summary className="cursor-pointer font-semibold">{invite.name}</summary>
        <p className="text-muted-foreground mt-2 mb-3">{invite.inviter} ti invita a collaborare.</p>
        <ConfirmInvitation invite={invite} email={email} />
      </details>
    ))}
  </section>
)

const NewSpace = ({ owner }: { owner: string }) => (
  <details className="group rounded-2xl border bg-white open:shadow-sm">
    <summary className="text-primary flex min-h-14 list-none items-center gap-2 px-5 text-[15px] font-semibold">
      <CirclePlus aria-hidden size={19} /> Nuovo spazio cliente{' '}
      <ChevronRight className="ml-auto group-open:rotate-90" size={16} aria-hidden />
    </summary>
    <div className="px-5 pb-5">
      <SpaceDraftForm owner={owner} />
    </div>
  </details>
)

const sharingLabel = ({ status, manager }: Space): string => {
  if (status !== 'active') {
    return spaceState[status]
  }
  return manager ? 'Condiviso · Gestore' : 'Condiviso'
}

const Overview = async ({ me, spaces }: { me: SessionMember; spaces: Space[] }) => {
  const overview = await teamOverview(me, spaces)
  return (
    <>
      {overview.missed.length > 0 && (
        <output className="text-destructive block p-5 text-sm">Da aggiornare · {overview.missed.join(', ')}</output>
      )}
      {overview.rows.length ? <Rows items={overview.rows} showSpace /> : <Empty>Tutto in pari.</Empty>}
      {overview.partial.length > 0 && (
        <p className="text-muted-foreground px-5 pb-5 text-sm">Cronologia parziale · {overview.partial.join(', ')}</p>
      )}
    </>
  )
}

interface SpacesPageProps {
  searchParams: Promise<{ [ACCEPT_PARAM]?: string }>
}

export default function SpacesPage({ searchParams }: SpacesPageProps) {
  return (
    <Suspense fallback={<SpacesSkeleton />}>
      <Spaces searchParams={searchParams} />
    </Suspense>
  )
}

const Spaces = async ({ searchParams }: SpacesPageProps) => {
  const query = await searchParams
  const token = query[ACCEPT_PARAM]
  const me = await getSessionUser()
  if (typeof token === 'string' && token) {
    if (!me) {
      redirect(invitePath(token))
    }
    return <Invite token={token} userId={me.userId} email={me.email} />
  }
  if (!me) {
    const { href } = await nextStep(me)
    redirect(href)
  }
  const [pending, spaces] = await Promise.all([pendingInvitations(me.userId), reachableSpaces(pool, me.userId)])
  if (!me.onboarded) {
    if (!pending.length) {
      const { href } = await nextStep(me)
      redirect(href)
    }
    return (
      <AuthCard title="I tuoi inviti">
        <Invitations pending={pending} email={me.email} />
      </AuthCard>
    )
  }
  const emptyTitle = pending.length ? 'Hai inviti da accettare' : 'Non hai spazi attivi'
  return (
    <Frame header={<FrameHeader me={me} />}>
      <div className="mb-7">
        <h1 className={heading}>{spaces.length ? 'I tuoi spazi' : emptyTitle}</h1>
        {!spaces.length && !pending.length && <p className={`mt-1.5 ${body}`}>Apri l’invito ricevuto per email o contatta il referente.</p>}
      </div>
      <div className={me.internal ? 'grid items-start gap-6 lg:grid-cols-[minmax(300px,0.85fr)_minmax(0,1.65fr)]' : 'max-w-2xl'}>
        <div className="flex min-w-0 flex-col gap-4">
          {pending.length > 0 && <Invitations pending={pending} email={me.email} />}
          {spaces.length > 0 && (
            <Panel>
              <ul className="divide-y">
                {spaces.map((space) => {
                  const internal = !isShared(space)
                  return (
                    <li key={space.id}>
                      <Link className={cn('group hover:bg-muted rounded-xl', SPACE_ROW)} href={spaceEntry(space)}>
                        <span
                          className={`grid size-10 shrink-0 place-items-center rounded-xl text-base font-semibold ${
                            internal ? 'bg-secondary text-muted-foreground' : 'bg-accent text-primary'
                          }`}
                        >
                          {internal ? <LockKeyhole size={18} /> : space.name.slice(0, 2).toUpperCase()}
                        </span>
                        <span className="min-w-0 flex-1">
                          <strong className="group-hover:text-primary block font-semibold">{spaceTitle(space)}</strong>
                          <span className="text-muted-foreground text-[13px]">{internal ? 'Solo il team' : sharingLabel(space)}</span>
                        </span>
                        <ChevronRight className="text-muted-foreground shrink-0" size={17} aria-hidden />
                      </Link>
                    </li>
                  )
                })}
              </ul>
            </Panel>
          )}
          {me.isAdmin && <NewSpace owner={me.handle} />}
        </div>
        {me.internal && (
          <Panel>
            <div className="space-y-1 border-b p-5 sm:px-6">
              <h2 className={subheading}>Da seguire</h2>
            </div>
            <Suspense
              fallback={
                <SkeletonStatus label="Caricamento delle richieste da seguire…">
                  <RequestRowsSkeleton />
                </SkeletonStatus>
              }
            >
              <Overview me={me} spaces={spaces} />
            </Suspense>
          </Panel>
        )}
      </div>
    </Frame>
  )
}
