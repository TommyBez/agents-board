import Link from 'next/link'
import { Archive, ArrowRight, Bot, ChevronRight, Pause, UserPlus } from 'lucide-react'
import { ActionForm } from '@/components/ui/action-form'
import { formatDate } from '@/lib/dates'
import type { SessionMember } from '@/lib/session'
import {
  appointContact,
  removeParticipant,
  revokeInvite,
  setAgentConnection,
  setMayConnect,
  setSpaceStatus,
} from '@/lib/spaces/actions'
import { actorIn } from '@/lib/spaces/actor'
import { openAssignments } from '@/lib/spaces/feed'
import { firstContactEmail, roster, spaceInvitations } from '@/lib/spaces/manage'
import { sideTitle, spaceState, type Space } from '@/lib/spaces/model'
import { sharedThreadPath } from '@/lib/spaces/routes'
import { InviteForm } from './invite'
import { PARTICIPANT_ROW } from './layouts'
import { body, link, Panel, subheading } from './panel'
import { PersonLine } from './person-line'

export function Lifecycle({ space: { status, path } }: { space: Space }) {
  const draft = status === 'draft'
  return (
    <Panel className="space-y-4 p-5">
      <h2 className={subheading}>{draft ? 'Apri la collaborazione' : status === 'active' ? 'Gestione dello spazio' : spaceState[status]}</h2>
      {status === 'active' ? (
        <div className="space-y-2">
          <ActionForm
            action={setSpaceStatus.bind(null, { space: path, status: 'paused' })}
            className="space-y-2"
            confirm="Sospendi per entrambe le parti accessi e notifiche. Le attività già avviate altrove possono continuare."
          >
            <button className="button">
              <Pause />
              Sospendi spazio
            </button>
          </ActionForm>
          <ActionForm
            action={setSpaceStatus.bind(null, { space: path, status: 'archived' })}
            className="space-y-2"
            confirm="Chiudi lo spazio e revoca inviti e collegamenti. La cronologia resta salvata."
          >
            <button className="button text-destructive">
              <Archive />
              Archivia spazio
            </button>
          </ActionForm>
        </div>
      ) : (
        <>
          <p className={body}>
            {draft
              ? 'Nessun invito automatico.'
              : status === 'paused'
                ? 'La riattivazione ripristina gli accessi validi.'
                : 'I vecchi collegamenti resteranno disabilitati.'}
          </p>
          <ActionForm action={setSpaceStatus.bind(null, { space: path, status: 'active' })} className="space-y-3">
            {!draft && (
              <label className="flex gap-2 text-sm">
                <input className="mt-1 size-4 shrink-0" type="checkbox" required />
                Ho controllato partecipanti, agenti e cronologia condivisa.
              </label>
            )}
            <button className="button primary min-h-10 w-full">
              {draft ? 'Attiva spazio' : 'Riattiva spazio'} <ArrowRight />
            </button>
          </ActionForm>
        </>
      )}
    </Panel>
  )
}

type Roster = Awaited<ReturnType<typeof roster>>
type Person = Roster['people'][number]
type Connection = Roster['connections'][number]

function connectionState({ enabled, authorized, seen, write }: Connection): string {
  const state = !enabled
    ? authorized
      ? 'Da abilitare'
      : 'Disabilitata'
    : !authorized
      ? 'Serve un nuovo consenso'
      : seen
        ? 'Ultimo contatto · ' + formatDate(seen)
        : 'In attesa del primo contatto'
  return authorized ? `${state} · ${write ? 'Scrittura' : 'Sola lettura'}` : state
}

function AgentConnection({ space, person, connection }: { space: Space; person: Person; connection: Connection }) {
  const { clientId, client, name, purpose, enabled } = connection
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-sidebar p-3 text-sm">
      <div className="min-w-0 flex-1 basis-44">
        <p className="flex items-start gap-2 font-semibold">
          <Bot size={17} aria-hidden className="mt-0.5 shrink-0" />
          {name ?? client}
        </p>
        <p className="mt-1 text-muted-foreground">{purpose}</p>
        <p className="mt-1 text-xs text-muted-foreground">{connectionState(connection)}</p>
      </div>
      {person.canConnect && space.status === 'active' && (
        <ActionForm
          action={setAgentConnection.bind(null, { space: space.path, person: person.id, client: clientId, enabled: !enabled })}
          className="space-y-2"
          confirm={enabled ? 'Revoca accesso e notifiche. Gli incarichi rimangono aperti.' : undefined}
        >
          <button className="button small">{enabled ? 'Revoca agente' : 'Abilita agente'}</button>
        </ActionForm>
      )}
    </div>
  )
}

function ManageAccess({ space, person }: { space: Space; person: Person }) {
  const target = { space: space.path, person: person.id }
  return (
    <details className="text-sm">
      <summary className="inline-flex min-h-8 items-center gap-1 font-medium text-primary">
        Gestisci accesso <ChevronRight size={14} />
      </summary>
      <div className="mt-2 flex flex-col items-start gap-2">
        {person.side === 'client' && !person.contact && (
          <ActionForm
            action={appointContact.bind(null, target)}
            className="space-y-2"
            confirm="Le decisioni in sospeso andranno richieste di nuovo."
          >
            <button className="button small">Nomina referente</button>
          </ActionForm>
        )}
        <ActionForm
          action={setMayConnect.bind(null, { ...target, allowed: !person.canConnect })}
          className="space-y-2"
          confirm={person.canConnect ? 'Revoca tutti i suoi agenti. La persona mantiene l’accesso.' : undefined}
        >
          <button className="button small">{person.canConnect ? 'Disabilita collegamenti' : 'Consenti collegamenti'}</button>
        </ActionForm>
        <ActionForm
          action={removeParticipant.bind(null, target)}
          className="space-y-2"
          confirm="La persona e i suoi agenti perderanno l’accesso. Messaggi e incarichi resteranno nello spazio."
        >
          <button className="button small text-destructive">Rimuovi dallo spazio</button>
        </ActionForm>
      </div>
    </details>
  )
}

function roleOf({ owner, contact, handle, suspended }: Person): string {
  const role = owner ? 'Gestore e referente' : contact ? 'Referente cliente' : handle ? 'Partecipante' : 'Profilo da completare'
  return suspended ? `${role} · Sospeso` : role
}

export async function Participants({ space }: { space: Space }) {
  const { people, connections } = await roster(space)
  return (
    <Panel>
      <div className="border-b p-5 sm:p-6">
        <h2 className={subheading}>Chi partecipa</h2>
      </div>
      <ul className="divide-y">
        {people.map((person) => (
          <li key={person.id} className={'space-y-3 ' + PARTICIPANT_ROW}>
            <PersonLine
              person={{ name: person.handle ? person.name : person.email, handle: person.handle ?? person.email, kind: 'human' }}
              aside={sideTitle(person.side, space.name)}
              detail={roleOf(person)}
            />
            {connections
              .filter((connection) => connection.userId === person.id)
              .map((connection) => (
                <AgentConnection key={connection.clientId} space={space} person={person} connection={connection} />
              ))}
            {!person.owner && <ManageAccess space={space} person={person} />}
          </li>
        ))}
      </ul>
    </Panel>
  )
}

export async function OpenWork({ me, space }: { me: SessionMember; space: Space }) {
  const actor = await actorIn(me, space)
  const [people, open] = await Promise.all([actor.people(), openAssignments(actor)])
  if (!open.length) return null
  return (
    <Panel className="space-y-2 p-5">
      <h2 className={subheading}>Incarichi aperti</h2>
      {open.map((row) => (
        <Link className="block rounded-lg px-2 py-2 text-sm hover:bg-muted" key={row.id} href={sharedThreadPath(space.path, row.id)}>
          <span className="font-medium">{row.title}</span>
          <span className="block text-muted-foreground">
            {people.some((p) => p.handle === row.assignee?.handle && p.canWrite) ? '@' + row.assignee?.handle : 'Da riassegnare'} · Apri →
          </span>
        </Link>
      ))}
    </Panel>
  )
}

type Invitation = Awaited<ReturnType<typeof spaceInvitations>>[number]

function invitationState({ status, sentAt }: Invitation, expired: boolean): string {
  if (status === 'canceled') return 'Revocato'
  if (status === 'accepted') return 'Accettato'
  if (expired) return 'Scaduto'
  return sentAt ? 'Inviato' : 'Invio non confermato'
}

function InvitationEntry({ space, invitation }: { space: Space; invitation: Invitation }) {
  const { id, email, side, canConnect, sentAt, expiresAt } = invitation
  const pending = invitation.status === 'pending'
  const expired = expiresAt <= new Date()
  return (
    <li className="space-y-2 py-3 text-sm">
      <p className="font-medium">{email}</p>
      <p className="text-[13px] text-muted-foreground">
        {invitationState(invitation, expired)} · {sideTitle(side, space.name)}
      </p>
      {pending && !expired && <p className="text-xs text-muted-foreground">Scade il {formatDate(expiresAt)}</p>}
      {pending && space.status === 'active' && (
        <details>
          <summary className={link}>{sentAt ? 'Reinvia' : 'Riprova invio'}</summary>
          <InviteForm space={space.path} name={space.name} email={email} side={side} agents={canConnect} resend />
        </details>
      )}
      {pending && !expired && (
        <ActionForm action={revokeInvite.bind(null, { space: space.path, invitation: id })}>
          <button className="button small">Revoca invito</button>
        </ActionForm>
      )}
    </li>
  )
}

export async function Invitations({ space }: { space: Space }) {
  const active = space.status === 'active'
  const [invitations, firstContact] = await Promise.all([spaceInvitations(space), firstContactEmail(space)])
  const prepared = active ? null : firstContact
  return (
    <>
      {active && (
        <Panel className="space-y-4 p-5">
          <h2 className={'flex items-center gap-2 ' + subheading}>
            <UserPlus className="text-primary" size={18} />
            Invita una persona
          </h2>
          <InviteForm name={space.name} space={space.path} email={firstContact ?? undefined} />
        </Panel>
      )}
      {(prepared || invitations.length > 0) && (
        <Panel className="p-5">
          <h2 className={'mb-2 ' + subheading}>Inviti</h2>
          <ul className="divide-y">
            {prepared && (
              <li className="space-y-2 py-3 text-sm">
                <p className="font-medium">{prepared}</p>
                <p className="text-[13px] text-muted-foreground">Preparato · {sideTitle('client', space.name)}</p>
              </li>
            )}
            {invitations.map((invitation) => (
              <InvitationEntry key={invitation.id} space={space} invitation={invitation} />
            ))}
          </ul>
        </Panel>
      )}
    </>
  )
}
