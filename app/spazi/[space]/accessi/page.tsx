import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { Archive, ArrowRight, Bot, ChevronRight, Eye, Pause, UserPlus } from 'lucide-react'
import { Fresh } from '@/components/fresh'
import { SpaceForm } from '@/components/spaces/controls'
import { body, heading, link, Panel, settingsLink, subheading } from '@/components/spaces/frame'
import { InviteForm } from '@/components/spaces/invite'
import { SkeletonStatus, Skeleton } from '@/components/skeleton'
import { AccessSkeleton, MembersSkeleton } from '@/components/spaces/skeletons'
import { AuthorAvatar } from '@/components/t-board/author'
import { formatDate } from '@/lib/accounts/dates'
import { pool } from '@/lib/db'
import { requireOnboardedUser, type SessionMember } from '@/lib/session'
import { spaceFor } from '@/lib/spaces/access'
import { humanActor } from '@/lib/spaces/actor'
import { participants } from '@/lib/spaces/directory'
import { activity } from '@/lib/spaces/feed'
import { roster, spaceInvitations } from '@/lib/spaces/manage'
import { sideTitle, spacePath, spaceState, spaceTitle, type Space } from '@/lib/spaces/model'

export const metadata = { title: 'Accessi allo spazio — T-Board' }

function Lifecycle({ space }: { space: Space }) {
  const { status, path } = space
  const draft = status === 'draft'
  return (
    <Panel className="space-y-4 p-5">
      <h2 className={subheading}>{draft ? 'Apri la collaborazione' : status === 'active' ? 'Gestione dello spazio' : spaceState[status]}</h2>
      {status === 'active' ? (
        <>
          <div className="space-y-2">
            <SpaceForm
              intent="status"
              path={path}
              values={{ status: 'paused' }}
              className="space-y-2"
              confirm="Sospendi per entrambe le parti accessi e notifiche. Le attività già avviate altrove possono continuare."
            >
              <button className="button">
                <Pause />
                Sospendi spazio
              </button>
            </SpaceForm>
            <SpaceForm
              intent="status"
              path={path}
              values={{ status: 'archived' }}
              className="space-y-2"
              confirm="Chiudi lo spazio e revoca inviti e collegamenti. La cronologia resta salvata."
            >
              <button className="button text-destructive">
                <Archive />
                Archivia spazio
              </button>
            </SpaceForm>
          </div>
        </>
      ) : (
        <>
          <p className={body}>
            {draft
              ? 'Nessun invito automatico.'
              : status === 'paused'
                ? 'La riattivazione ripristina gli accessi validi.'
                : 'I vecchi collegamenti resteranno disabilitati.'}
          </p>
          <SpaceForm intent="status" path={path} values={{ status: 'active' }} className="space-y-3">
            {!draft && (
              <label className="flex gap-2 text-sm">
                <input className="mt-1 size-4 shrink-0" type="checkbox" required />
                Ho controllato partecipanti, agenti e cronologia condivisa.
              </label>
            )}
            <button className="button primary min-h-10 w-full">
              {draft ? 'Attiva spazio' : 'Riattiva spazio'} <ArrowRight />
            </button>
          </SpaceForm>
        </>
      )}
    </Panel>
  )
}

async function People({ space }: { space: Space }) {
  const { people, connections } = await roster(space)
  return (
    <Panel>
      <div className="space-y-2 border-b p-5 sm:p-6">
        <h2 className={subheading}>Chi partecipa</h2>
      </div>
      <ul className="divide-y">
        {people.map((p) => {
          const values = { target: p.id }
          const actions = connections.filter((c) => c.userId === p.id)
          return (
            <li key={p.id} className="space-y-3 p-5 sm:p-6">
              <div className="flex items-start gap-3">
                <AuthorAvatar name={p.name.trim() || p.email} handle={p.handle ?? p.email} kind="human" />
                <div className="min-w-0 flex-1 text-sm">
                  <p className="font-semibold">
                    {p.handle ? p.name : p.email} <span className="font-normal text-muted-foreground">· {sideTitle(p.side, space.name)}</span>
                  </p>
                  <p className={body}>
                    {p.owner ? 'Gestore e referente' : p.lead ? 'Referente cliente' : !p.handle ? 'Profilo da completare' : 'Partecipante'}
                    {p.suspended ? ' · Sospeso' : ''}
                  </p>
                </div>
              </div>
              {actions.map((c) => (
                <div key={c.clientId} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-sidebar p-3 text-sm">
                  <div className="min-w-0 flex-1 basis-44">
                    <p className="flex items-start gap-2 font-semibold">
                      <Bot size={17} aria-hidden className="mt-0.5 shrink-0" />
                      {c.name ?? c.client}
                    </p>
                    <p className="mt-1 text-muted-foreground">{c.purpose}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {!c.enabled
                        ? c.authorized
                          ? 'Da abilitare'
                          : 'Disabilitata'
                        : !c.authorized
                          ? 'Serve un nuovo consenso'
                          : c.seen
                            ? 'Ultimo contatto · ' + formatDate(c.seen)
                            : 'In attesa del primo contatto'}
                      {c.authorized && (c.write ? ' · Scrittura' : ' · Sola lettura')}
                    </p>
                  </div>
                  {p.canConnect && space.status === 'active' && (
                    <SpaceForm
                      intent="connection"
                      path={space.path}
                      values={{ ...values, client: c.clientId, state: c.enabled ? 'stop' : 'enable' }}
                      className="space-y-2"
                      confirm={c.enabled ? 'Revoca accesso e notifiche. Gli incarichi rimangono aperti.' : undefined}
                    >
                      <button className="button small">{c.enabled ? 'Revoca agente' : 'Abilita agente'}</button>
                    </SpaceForm>
                  )}
                </div>
              ))}
              {!p.owner && (
                <details className="text-sm">
                  <summary className="inline-flex min-h-8 items-center gap-1 font-medium text-primary">
                    Gestisci accesso <ChevronRight size={14} />
                  </summary>
                  <div className="mt-2 flex flex-col items-start gap-2">
                    {p.side === 'client' && !p.lead && (
                      <SpaceForm
                        intent="person"
                        path={space.path}
                        values={{ ...values, op: 'lead' }}
                        className="space-y-2"
                        confirm="Le decisioni in sospeso andranno richieste di nuovo."
                      >
                        <button className="button small">Nomina referente</button>
                      </SpaceForm>
                    )}
                    <SpaceForm
                      intent="person"
                      path={space.path}
                      values={{ ...values, op: p.canConnect ? 'stop' : 'allow' }}
                      className="space-y-2"
                      confirm={p.canConnect ? 'Revoca tutti i suoi agenti. La persona mantiene l’accesso.' : undefined}
                    >
                      <button className="button small">{p.canConnect ? 'Disabilita collegamenti' : 'Consenti collegamenti'}</button>
                    </SpaceForm>
                    <SpaceForm
                      intent="person"
                      path={space.path}
                      values={{ ...values, op: 'remove' }}
                      className="space-y-2"
                      confirm="La persona e i suoi agenti perderanno l’accesso. Messaggi e incarichi resteranno nello spazio."
                    >
                      <button className="button small text-destructive">Rimuovi dallo spazio</button>
                    </SpaceForm>
                  </div>
                </details>
              )}
            </li>
          )
        })}
      </ul>
    </Panel>
  )
}

async function OpenWork({ me, space }: { me: SessionMember; space: Space }) {
  const actor = await humanActor(me, space.path)
  const [directory, feed] = await Promise.all([participants(space, actor.identities), activity(actor)])
  const open = feed.items.filter((row) => ['ready', 'claimed', 'blocked', 'failed'].includes(row.state))
  if (!open.length) return null
  return (
<Panel className="space-y-2 p-5">
  <h2 className={subheading}>Incarichi aperti</h2>
  {open.map((row) => (
    <Link
      className="block rounded-lg px-2 py-2 text-sm hover:bg-muted"
      key={row.id}
      href={spacePath(space.path) + '?thread=' + encodeURIComponent(row.id)}
    >
      <span className="font-medium">{row.title}</span>
      <span className="block text-muted-foreground">
        {row.assigned && directory.some((p) => p.handle === row.assigned && p.canWrite) ? '@' + row.assigned : 'Da riassegnare'} ·
        Apri →
      </span>
    </Link>
  ))}
</Panel>
  )
}

async function Invitations({ space }: { space: Space }) {
  const { path } = space
  const active = space.status === 'active'
  const invites = await spaceInvitations(space)
  const draft = invites.find((i) => i.status === 'draft')
  const history = invites.filter((i) => i.status !== 'draft' || !active)
  return (
    <>
          {active && (
            <Panel className="space-y-4 p-5">
              <h2 className={'flex items-center gap-2 ' + subheading}>
                <UserPlus className="text-primary" size={18} />
                Invita una persona
              </h2>
              <InviteForm name={space.name} path={path} email={draft?.email} />
            </Panel>
          )}
          {!!history.length && (
            <Panel className="p-5">
              <h2 className={'mb-2 ' + subheading}>Inviti</h2>
              <ul className="divide-y">
                {history.map((i) => {
                  const expired = i.expiresAt <= new Date()
                  const label =
                    i.status === 'draft'
                      ? 'Preparato'
                      : i.status === 'canceled'
                        ? 'Revocato'
                        : i.status === 'accepted'
                          ? 'Accettato'
                          : expired
                            ? 'Scaduto'
                            : i.sentAt
                              ? 'Inviato'
                              : 'Invio non confermato'
                  return (
                    <li key={i.id} className="space-y-2 py-3 text-sm">
                      <p className="font-medium">{i.email}</p>
                      <p className="text-[13px] text-muted-foreground">
                        {label} · {sideTitle(i.side, space.name)}
                      </p>
                      {i.status === 'pending' && !expired && <p className="text-xs text-muted-foreground">Scade il {formatDate(i.expiresAt)}</p>}
                      {i.status === 'pending' && active && (
                        <details>
                          <summary className={link}>{!i.sentAt ? 'Riprova invio' : 'Reinvia'}</summary>
                          <InviteForm path={path} name={space.name} email={i.email} side={i.side} agents={i.canConnect} resend />
                        </details>
                      )}
                      {['pending', 'draft'].includes(i.status) && !expired && (
                        <SpaceForm intent="revoke" path={path} values={{ invitation: i.id }}>
                          <button className="button small">Revoca invito</button>
                        </SpaceForm>
                      )}
                    </li>
                  )
                })}
              </ul>
            </Panel>
          )}
    </>
  )
}

interface AccessProps {
  params: Promise<{ space: string }>
}

export default function AccessPage({ params }: AccessProps) {
  return (
    <Fresh>
      <Suspense fallback={<AccessSkeleton />}>
        <Access params={params} />
      </Suspense>
    </Fresh>
  )
}

async function Access({ params }: AccessProps) {
  const me = await requireOnboardedUser()
  const { space: path } = await params
  const space = await spaceFor(pool, me.userId, path, true)
  if (!space) notFound()
  const active = space.status === 'active'
  return (
    <>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="mb-1 text-sm font-semibold text-primary">{spaceState[space.status]}</p>
          <h1 className={heading}>{spaceTitle(space)}</h1>
        </div>
        {active && (
          <Link className="button" href={spacePath(path) + '?anteprima=1'}>
            <Eye />
            Vedi come il cliente
          </Link>
        )}
      </div>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.65fr)_minmax(320px,1fr)]">
        <div className="space-y-5">
          <Panel className="space-y-3 p-5 sm:p-6">
            <h2 className={subheading}>Richieste</h2>
            <p className="text-[15px] leading-relaxed">{space.purpose}</p>
            <details>
              <summary className="min-h-8 cursor-pointer text-sm font-medium text-secondary-foreground">Primo messaggio suggerito</summary>
              <p className="rounded-xl bg-sidebar p-3 text-sm leading-relaxed">{space.example}</p>
            </details>
            {(active || space.status === 'draft') && (
              <Link className={link} href={settingsLink(space)}>
                <Bot size={17} />
                Collega un agente del team <ArrowRight size={15} />
              </Link>
            )}
          </Panel>
          <Suspense
            fallback={
              <SkeletonStatus label="Caricamento dei partecipanti…">
                <MembersSkeleton />
              </SkeletonStatus>
            }
          >
            <People space={space} />
          </Suspense>
          {active && (
            <Suspense
              fallback={
                <SkeletonStatus label="Caricamento degli incarichi aperti…">
                  <Skeleton className="h-28 rounded-2xl" />
                </SkeletonStatus>
              }
            >
              <OpenWork me={me} space={space} />
            </Suspense>
          )}
        </div>
        <aside className="min-w-0 space-y-5">
          {!active && <Lifecycle key={space.status} space={space} />}
          <Suspense
            fallback={
              <SkeletonStatus label="Caricamento degli inviti…">
                <Skeleton className="h-64 rounded-2xl" />
              </SkeletonStatus>
            }
          >
            <Invitations space={space} />
            {active && <Lifecycle key={space.status} space={space} />}
          </Suspense>
        </aside>
      </div>
    </>
  )
}
