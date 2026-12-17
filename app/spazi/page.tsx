import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'
import { Input } from '@ui-sdk/react/input'
import { ArrowRight, CheckCircle2, ChevronRight, CirclePlus, LockKeyhole, UsersRound } from 'lucide-react'
import { Fresh } from '@/components/fresh'
import { AuthCard, FIELD_CLASS, PRIMARY_BUTTON } from '@/components/account/form-ui'
import { Frame } from '@/components/spaces/frame'
import { FrameHeader } from '@/components/spaces/header'
import { SPACE_ROW } from '@/components/spaces/layouts'
import { body, heading, link, Panel, subheading } from '@/components/spaces/panel'
import { Empty, Rows } from '@/components/spaces/rows'
import { RequestRowsSkeleton, SpacesSkeleton } from '@/components/spaces/skeletons'
import { SpaceForm } from '@/components/spaces/space-form'
import { SkeletonStatus } from '@/components/skeleton'
import { EMAIL_MAX_LENGTH } from '@/lib/accounts/credentials'
import { formatDate } from '@/lib/dates'
import { nextStep } from '@/lib/accounts/entry'
import { invitePath } from '@/lib/accounts/routes'
import { spaceEntry } from '@/lib/channels/routes'
import { pool } from '@/lib/db'
import { getSessionUser, type SessionMember } from '@/lib/session'
import { reachableSpaces } from '@/lib/spaces/access'
import { acceptInvite, openSpaceDraft } from '@/lib/spaces/actions'
import { teamOverview } from '@/lib/spaces/feed'
import { invitationFor, pendingInvitations, type SpaceInvitation } from '@/lib/spaces/invitations'
import { isShared } from '@/lib/spaces/identity'
import { sideTitle, spaceState, spaceTitle, DEFAULT_EXAMPLE, type Space } from '@/lib/spaces/model'
import { MAX_EXAMPLE, MAX_SPACE_NAME, MAX_SPACE_PURPOSE } from '@/lib/spaces/limits'
import { ACCEPT_PARAM, spacePath } from '@/lib/spaces/routes'
import { cn } from '@/lib/utils'

export const metadata = { title: 'Spazi — T-Board', referrer: 'no-referrer' as const }

async function Invite({ token, userId, email }: { token: string; userId: string; email: string }) {
  const invite = await invitationFor(token, userId)
  if (!invite)
    return (
      <AuthCard title="Invito non disponibile" subtitle="Controlla l’account o chiedi un nuovo invito.">
        <Link className={link} href="/">
          Torna a T-Board
        </Link>
      </AuthCard>
    )
  if (invite.accepted) redirect(spacePath(invite.path))
  return (
    <AuthCard title={invite.name} subtitle={invite.inviter + ' ti invita a collaborare.'}>
      <ConfirmInvitation invite={invite} email={email} />
    </AuthCard>
  )
}

function ConfirmInvitation({ invite, email }: { invite: SpaceInvitation; email: string }) {
  return (
    <div className="space-y-4 text-[15px] leading-relaxed">
      <p className="font-semibold">{invite.purpose}</p>
      <div className="rounded-xl bg-sidebar p-4 text-sm">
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
      <SpaceForm action={acceptInvite.bind(null, { invitation: invite.id })} className="flex flex-col">
        <button className={PRIMARY_BUTTON}>
          Accetta e continua <ArrowRight />
        </button>
      </SpaceForm>
      <p className="text-xs text-muted-foreground">Scade il {formatDate(invite.expiresAt)}</p>
    </div>
  )
}

function Invitations({ pending, email }: { pending: SpaceInvitation[]; email: string }) {
  return (
    <section className="space-y-3">
      {pending.map((invite) => (
        <details key={invite.id} open={pending.length === 1} className="rounded-xl border bg-white p-4 text-sm">
          <summary className="cursor-pointer font-semibold">{invite.name}</summary>
          <p className="mb-3 mt-2 text-muted-foreground">{invite.inviter} ti invita a collaborare.</p>
          <ConfirmInvitation invite={invite} email={email} />
        </details>
      ))}
    </section>
  )
}

function NewSpace({ owner }: { owner: string }) {
  return (
    <details className="group rounded-2xl border bg-white open:shadow-sm">
      <summary className="flex min-h-14 list-none items-center gap-2 px-5 text-[15px] font-semibold text-primary">
        <CirclePlus aria-hidden size={19} /> Nuovo spazio cliente <ChevronRight className="ml-auto group-open:rotate-90" size={16} aria-hidden />
      </summary>
      <div className="px-5 pb-5">
        <SpaceForm action={openSpaceDraft} className="flex flex-col gap-4">
          <p className={body}>Referente del team · @{owner}</p>
          <label className="label">
            Nome del cliente
            <Input className={FIELD_CLASS} name="name" required maxLength={MAX_SPACE_NAME} placeholder="Aurora" />
          </label>
          <label className="label">
            Su cosa lavorerete?
            <textarea
              className="field"
              rows={3}
              name="purpose"
              required
              maxLength={MAX_SPACE_PURPOSE}
              placeholder="Rivediamo insieme i testi prima della pubblicazione."
            />
          </label>
          <label className="label">
            Email del primo contatto (facoltativa)
            <Input name="email" type="email" className={FIELD_CLASS} placeholder="nome@azienda.it" maxLength={EMAIL_MAX_LENGTH} />
          </label>
          <label className="label">
            Primo messaggio suggerito
            <textarea name="example" rows={3} className="field" defaultValue={DEFAULT_EXAMPLE} maxLength={MAX_EXAMPLE} />
          </label>
          <button className={PRIMARY_BUTTON}>
            Salva bozza <ArrowRight />
          </button>
          <p className="text-xs text-muted-foreground">La bozza non invia inviti.</p>
        </SpaceForm>
      </div>
    </details>
  )
}

async function Overview({ me, spaces }: { me: SessionMember; spaces: Space[] }) {
  const overview = await teamOverview(me, spaces)
  return (
    <>
      {overview.missed.length > 0 && (
        <p role="status" className="p-5 text-sm text-destructive">
          Da aggiornare · {overview.missed.join(', ')}
        </p>
      )}
      {overview.rows.length ? <Rows items={overview.rows} showSpace /> : <Empty>Tutto in pari.</Empty>}
      {overview.partial.length > 0 && (
        <p className="px-5 pb-5 text-sm text-muted-foreground">Cronologia parziale · {overview.partial.join(', ')}</p>
      )}
    </>
  )
}

interface SpacesPageProps {
  searchParams: Promise<{ [ACCEPT_PARAM]?: string }>
}

export default function SpacesPage({ searchParams }: SpacesPageProps) {
  return (
    <Fresh>
      <Suspense fallback={<SpacesSkeleton />}>
        <Spaces searchParams={searchParams} />
      </Suspense>
    </Fresh>
  )
}

async function Spaces({ searchParams }: SpacesPageProps) {
  const token = (await searchParams)[ACCEPT_PARAM]
  const me = await getSessionUser()
  if (typeof token === 'string' && token) {
    if (!me) redirect(invitePath(token))
    return <Invite token={token} userId={me.userId} email={me.email} />
  }
  if (!me) redirect((await nextStep(me)).href)
  const [pending, spaces] = await Promise.all([pendingInvitations(me.userId), reachableSpaces(pool, me.userId)])
  if (!me.onboarded) {
    if (!pending.length) redirect((await nextStep(me)).href)
    return (
      <AuthCard title="I tuoi inviti">
        <Invitations pending={pending} email={me.email} />
      </AuthCard>
    )
  }
  return (
    <Frame header={<FrameHeader me={me} />}>
      <div className="mb-7">
        <h1 className={heading}>{spaces.length ? 'I tuoi spazi' : pending.length ? 'Hai inviti da accettare' : 'Non hai spazi attivi'}</h1>
        {!spaces.length && !pending.length && <p className={'mt-1.5 ' + body}>Apri l’invito ricevuto per email o contatta il referente.</p>}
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
                      <Link className={cn('group rounded-xl hover:bg-muted', SPACE_ROW)} href={spaceEntry(space)}>
                        <span
                          className={
                            'grid size-10 shrink-0 place-items-center rounded-xl text-base font-semibold ' +
                            (internal ? 'bg-secondary text-muted-foreground' : 'bg-accent text-primary')
                          }
                        >
                          {internal ? <LockKeyhole size={18} /> : space.name.slice(0, 2).toUpperCase()}
                        </span>
                        <span className="min-w-0 flex-1">
                          <strong className="block font-semibold group-hover:text-primary">{spaceTitle(space)}</strong>
                          <span className="text-[13px] text-muted-foreground">
                            {internal
                              ? 'Solo il team'
                              : space.status !== 'active'
                                ? spaceState[space.status]
                                : space.manager
                                  ? 'Condiviso · Gestore'
                                  : 'Condiviso'}
                          </span>
                        </span>
                        <ChevronRight className="shrink-0 text-muted-foreground" size={17} aria-hidden />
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
