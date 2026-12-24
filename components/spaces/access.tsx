import { Archive, ArrowRight, Bot, ChevronRight, Pause, UserPlus } from 'lucide-react'
import Link from 'next/link'

import { ActionForm } from '@/components/ui/action-form'
import { channelTitle } from '@/lib/channels/policy'
import { threadPath } from '@/lib/channels/routes'
import { channelAccess, INTERNAL_SCOPE } from '@/lib/channels/visibility'
import { formatDate } from '@/lib/dates'
import { db } from '@/lib/db'
import type { SessionMember } from '@/lib/session'
import { appointContact, removeParticipant, revokeInvite, setAgentConnection, setMayConnect, setSpaceStatus } from '@/lib/spaces/actions'
import { actorIn } from '@/lib/spaces/actor'
import { openAssignments } from '@/lib/spaces/feed'
import { isShared } from '@/lib/spaces/identity'
import { firstContactEmail, roster, spaceInvitations } from '@/lib/spaces/manage'
import { sideTitle, spaceState, spaceTitle } from '@/lib/spaces/model'
import type { Space } from '@/lib/spaces/model'
import { sharedThreadPath } from '@/lib/spaces/routes'
import { taskList } from '@/lib/tasks/queries'
import { isFinished } from '@/lib/tasks/state'

import { InviteForm } from './invite'
import { PARTICIPANT_ROW } from './layouts'
import { body, link, Panel, subheading } from './panel'
import { PersonLine } from './person-line'

const LIFECYCLE_TITLES: Record<Space['status'], string> = {
  draft: 'Apri la collaborazione',
  active: 'Gestione dello spazio',
  paused: spaceState.paused,
  archived: spaceState.archived,
}

export const Lifecycle = ({ space: { status, path } }: { space: Space }) => {
  const draft = status === 'draft'
  const reopening =
    status === 'paused' ? 'La riattivazione ripristina gli accessi validi.' : 'I vecchi collegamenti resteranno disabilitati.'
  return (
    <Panel className="space-y-4 p-5">
      <h2 className={subheading}>{LIFECYCLE_TITLES[status]}</h2>
      {status === 'active' ? (
        <div className="space-y-2">
          <ActionForm
            action={setSpaceStatus.bind(null, { space: path, status: 'paused' })}
            className="space-y-2"
            confirm="Sospendi per entrambe le parti accessi e notifiche. Le attività già avviate altrove possono continuare."
          >
            <button type="submit" className="button">
              <Pause />
              Sospendi spazio
            </button>
          </ActionForm>
          <ActionForm
            action={setSpaceStatus.bind(null, { space: path, status: 'archived' })}
            className="space-y-2"
            confirm="Chiudi lo spazio e revoca inviti e collegamenti. La cronologia resta salvata."
          >
            <button type="submit" className="button text-destructive">
              <Archive />
              Archivia spazio
            </button>
          </ActionForm>
        </div>
      ) : (
        <>
          <p className={body}>{draft ? 'Nessun invito automatico.' : reopening}</p>
          <ActionForm action={setSpaceStatus.bind(null, { space: path, status: 'active' })} className="space-y-3">
            {!draft && (
              <label className="flex gap-2 text-sm">
                <input className="mt-1 size-4 shrink-0" type="checkbox" required />
                Ho controllato partecipanti, agenti e cronologia condivisa.
              </label>
            )}
            <button type="submit" className="button primary min-h-10 w-full">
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

const authorizedState = ({ enabled, seen }: Connection): string => {
  if (!enabled) {
    return 'Da abilitare'
  }
  return seen ? `Ultimo contatto · ${formatDate(seen)}` : 'In attesa del primo contatto'
}

const connectionState = (connection: Connection): string => {
  if (connection.authorized) {
    return `${authorizedState(connection)} · ${connection.write ? 'Scrittura' : 'Sola lettura'}`
  }
  return connection.enabled ? 'Serve un nuovo consenso' : 'Disabilitata'
}

const AgentConnection = ({ space, person, connection }: { space: Space; person: Person; connection: Connection }) => {
  const { clientId, name, purpose, enabled } = connection
  return (
    <div className="bg-sidebar flex flex-wrap items-center justify-between gap-3 rounded-xl p-3 text-sm">
      <div className="min-w-0 flex-1 basis-44">
        <p className="flex items-start gap-2 font-semibold">
          <Bot size={17} aria-hidden className="mt-0.5 shrink-0" />
          {name}
        </p>
        {purpose && <p className="text-muted-foreground mt-1">{purpose}</p>}
        <p className="text-muted-foreground mt-1 text-xs">{connectionState(connection)}</p>
      </div>
      {person.canConnect && space.status === 'active' && (
        <ActionForm
          action={setAgentConnection.bind(null, { space: space.path, person: person.id, client: clientId, enabled: !enabled })}
          className="space-y-2"
          confirm={enabled ? 'Revoca accesso, notifiche e messaggi programmati. Il lavoro assegnato resta aperto.' : undefined}
        >
          <button type="submit" className="button small">
            {enabled ? 'Revoca agente' : 'Abilita agente'}
          </button>
        </ActionForm>
      )}
    </div>
  )
}

const REMOVED_FROM_CLIENT_SPACE = [
  'Perde subito l’accesso allo spazio, insieme ai suoi agenti.',
  'Gli incarichi aperti, suoi e dei suoi agenti, restano senza responsabile. Li trovi in questa pagina.',
  'Le decisioni in attesa di una sua risposta vanno chieste di nuovo.',
  'Messaggi e risultati restano, con il suo nome.',
]
const REMOVED_FROM_INTERNO = [
  'Perde subito l’accesso a tutti i canali di Interno, anche privati. I suoi agenti in Interno vengono scollegati.',
  'I suoi messaggi programmati e quelli dei suoi agenti vengono annullati.',
  'I task aperti, suoi e dei suoi agenti, restano senza responsabile. In questa pagina trovi quelli dei canali che leggi.',
  'Messaggi e risultati restano, con il suo nome.',
  'L’account e gli altri suoi spazi non cambiano. Per ora non puoi invitare di nuovo in Interno chi ha già un account.',
]

const ManageAccess = ({ space, person }: { space: Space; person: Person }) => {
  const target = { space: space.path, person: person.id }
  return (
    <details className="text-sm">
      <summary className="text-primary inline-flex min-h-8 items-center gap-1 font-medium">
        Gestisci accesso <ChevronRight size={14} />
      </summary>
      <div className="mt-2 flex flex-col items-start gap-2">
        {person.side === 'client' && !person.contact && (
          <ActionForm
            action={appointContact.bind(null, target)}
            className="space-y-2"
            confirm="Le decisioni in sospeso andranno richieste di nuovo."
          >
            <button type="submit" className="button small">
              Nomina referente
            </button>
          </ActionForm>
        )}
        <ActionForm
          action={setMayConnect.bind(null, { ...target, allowed: !person.canConnect })}
          className="space-y-2"
          confirm={
            person.canConnect
              ? 'Revoca tutti i suoi agenti e annulla i loro messaggi programmati. La persona mantiene l’accesso.'
              : undefined
          }
        >
          <button type="submit" className="button small">
            {person.canConnect ? 'Disabilita collegamenti' : 'Consenti collegamenti'}
          </button>
        </ActionForm>
        <ActionForm
          action={removeParticipant.bind(null, target)}
          className="space-y-2"
          effects={isShared(space) ? REMOVED_FROM_CLIENT_SPACE : REMOVED_FROM_INTERNO}
          confirm={`Rimuovi ${person.handle === null ? person.email : `@${person.handle}`} da ${spaceTitle(space)}`}
        >
          <button type="submit" className="button small text-destructive">
            Rimuovi dallo spazio
          </button>
        </ActionForm>
      </div>
    </details>
  )
}

const activeRole = ({ owner, contact, handle }: Person): string => {
  if (owner) {
    return 'Gestore e referente'
  }
  if (contact) {
    return 'Referente cliente'
  }
  return handle === null ? 'Profilo da completare' : 'Partecipante'
}

const roleOf = (person: Person): string => (person.suspended ? `${activeRole(person)} · Sospeso` : activeRole(person))

export const Participants = async ({ space }: { space: Space }) => {
  const { people, connections } = await roster(space)
  return (
    <Panel>
      <div className="border-b p-5 sm:p-6">
        <h2 className={subheading}>Chi partecipa</h2>
      </div>
      <ul className="divide-y">
        {people.map((person) => (
          <li key={person.id} className={`space-y-3 ${PARTICIPANT_ROW}`}>
            <PersonLine
              person={{ name: person.handle === null ? person.email : person.name, handle: person.handle ?? person.email, kind: 'human' }}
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

export const OpenWork = async ({ me, space }: { me: SessionMember; space: Space }) => {
  const actor = await actorIn(me, space)
  const [people, open] = await Promise.all([actor.people(), openAssignments(actor)])
  if (!open.length) {
    return null
  }
  return (
    <Panel className="space-y-2 p-5">
      <h2 className={subheading}>Incarichi aperti</h2>
      {open.map((row) => (
        <Link className="hover:bg-muted block rounded-lg px-2 py-2 text-sm" key={row.id} href={sharedThreadPath(space.path, row.id)}>
          <span className="font-medium">{row.title}</span>
          <span className="text-muted-foreground block">
            {people.some((p) => p.handle === row.assignee?.handle && p.canWrite) ? `@${row.assignee?.handle}` : 'Da riassegnare'} · Apri →
          </span>
        </Link>
      ))}
    </Panel>
  )
}

export const UnassignedTasks = async ({ me }: { me: SessionMember }) => {
  const { items, channelRequired } = await taskList(me, await channelAccess(db, me.userId, INTERNAL_SCOPE), {})
  const waiting = items.filter(({ state, workingBy, assignee }) => !isFinished(state) && workingBy === null && assignee?.listed !== true)
  if (!waiting.length && channelRequired !== true) {
    return null
  }
  return (
    <Panel className="space-y-2 p-5">
      <h2 className={subheading}>Task senza responsabile</h2>
      {channelRequired === true && (
        <p className={body}>I canali sono troppi per un solo elenco. Controlla i task aperti nei singoli canali.</p>
      )}
      {waiting.map(({ id, channel, text }) => (
        <Link className="hover:bg-muted block rounded-lg px-2 py-2 text-sm" key={id} href={threadPath(channel, id)}>
          <span className="line-clamp-2 font-medium">{text}</span>
          <span className="text-muted-foreground block">{channelTitle(channel)} · Apri →</span>
        </Link>
      ))}
    </Panel>
  )
}

type Invitation = Awaited<ReturnType<typeof spaceInvitations>>[number]

const invitationState = ({ status, sentAt }: Invitation, expired: boolean): string => {
  if (status === 'canceled') {
    return 'Revocato'
  }
  if (status === 'accepted') {
    return 'Accettato'
  }
  if (expired) {
    return 'Scaduto'
  }
  return sentAt ? 'Inviato' : 'Invio non confermato'
}

const InvitationEntry = ({ space, invitation, expired }: { space: Space; invitation: Invitation; expired: boolean }) => {
  const { id, email, side, canConnect, sentAt, expiresAt } = invitation
  const pending = invitation.status === 'pending'
  return (
    <li className="space-y-2 py-3 text-sm">
      <p className="font-medium">{email}</p>
      <p className="text-muted-foreground text-[13px]">
        {invitationState(invitation, expired)} · {sideTitle(side, space.name)}
      </p>
      {pending && !expired && <p className="text-muted-foreground text-xs">Scade il {formatDate(expiresAt)}</p>}
      {pending && space.status === 'active' && (
        <details>
          <summary className={link}>{sentAt ? 'Reinvia' : 'Riprova invio'}</summary>
          <InviteForm space={space.path} name={space.name} email={email} side={side} agents={canConnect} resend />
        </details>
      )}
      {pending && !expired && (
        <ActionForm action={revokeInvite.bind(null, { space: space.path, invitation: id })}>
          <button type="submit" className="button small">
            Revoca invito
          </button>
        </ActionForm>
      )}
    </li>
  )
}

export const Invitations = async ({ space }: { space: Space }) => {
  const active = space.status === 'active'
  const [invitations, firstContact] = await Promise.all([spaceInvitations(space), firstContactEmail(space)])
  const prepared = active ? null : firstContact
  const now = new Date()
  return (
    <>
      {active && (
        <Panel className="space-y-4 p-5">
          <h2 className={`flex items-center gap-2 ${subheading}`}>
            <UserPlus className="text-primary" size={18} />
            Invita una persona
          </h2>
          <InviteForm name={space.name} space={space.path} email={firstContact ?? undefined} />
        </Panel>
      )}
      {(prepared !== null || invitations.length > 0) && (
        <Panel className="p-5">
          <h2 className={`mb-2 ${subheading}`}>Inviti</h2>
          <ul className="divide-y">
            {prepared !== null && (
              <li className="space-y-2 py-3 text-sm">
                <p className="font-medium">{prepared}</p>
                <p className="text-muted-foreground text-[13px]">Preparato · {sideTitle('client', space.name)}</p>
              </li>
            )}
            {invitations.map((invitation) => (
              <InvitationEntry key={invitation.id} space={space} invitation={invitation} expired={invitation.expiresAt <= now} />
            ))}
          </ul>
        </Panel>
      )}
    </>
  )
}
