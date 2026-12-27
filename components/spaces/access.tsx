import { Archive, ArrowRight, Bot, ChevronRight, Eye, Pause, UserPlus } from 'lucide-react'

import { ActionForm } from '@/components/ui/action-form'
import { body, link, Panel, subheading } from '@/components/ui/panel'
import { formatDate } from '@/lib/dates'
import { appointContact, removeParticipant, setAgentConnection, setMayConnect, startPreview } from '@/lib/spaces/actions'
import { spaceInvitations } from '@/lib/spaces/invitations'
import { firstContactEmail, roster } from '@/lib/spaces/manage'
import { SIDE_NAME, sideTitle, spaceState, spaceTitle } from '@/lib/spaces/model'
import type { Space } from '@/lib/spaces/model'

import { InvitationEntry } from './invitation-entry'
import { InviteForm } from './invite'
import { PARTICIPANT_ROW } from './layouts'
import { OPEN_WORK } from './open-work'
import { PersonLine } from './person-line'
import { StatusForm } from './status-form'

const SCHEDULES_CANCELED = 'I messaggi programmati vengono annullati e non tornano alla riapertura.'

const OpenSpaceControls = ({ path, openTasks }: { path: string; openTasks: number }) => (
  <>
    <div className="flex flex-wrap items-start gap-2">
      <ActionForm action={startPreview.bind(null, { space: path })}>
        <button type="submit" className="button">
          <Eye />
          Vedi come il cliente
        </button>
      </ActionForm>
      <StatusForm
        space={path}
        status="paused"
        className="space-y-2"
        confirm={`Sospendi per entrambe le parti accessi e notifiche. Le attività già avviate altrove possono continuare. ${SCHEDULES_CANCELED}`}
      >
        <button type="submit" className="button">
          <Pause />
          Sospendi spazio
        </button>
      </StatusForm>
      {openTasks === 0 && (
        <StatusForm
          space={path}
          status="archived"
          className="space-y-2"
          confirm={`Chiudi lo spazio e revoca inviti e collegamenti. La cronologia resta salvata. ${SCHEDULES_CANCELED}`}
        >
          <button type="submit" className="button text-destructive">
            <Archive />
            Archivia spazio
          </button>
        </StatusForm>
      )}
    </div>
    {openTasks > 0 && (
      <p className={body}>
        Per archiviare, concludi o annulla {openTasks === 1 ? 'il task aperto' : `i ${openTasks} task aperti`}.{' '}
        <a className={link} href={`#${OPEN_WORK}`}>
          Vedi i task aperti
        </a>
      </p>
    )}
  </>
)

const OPENING: Record<Exclude<Space['status'], 'active'>, { effect: string; submit: string }> = {
  draft: { effect: 'Nessun invito automatico.', submit: 'Attiva spazio' },
  paused: { effect: 'La riattivazione ripristina gli accessi validi.', submit: 'Riattiva spazio' },
  archived: { effect: 'I vecchi collegamenti resteranno disabilitati.', submit: 'Riattiva spazio' },
}

const ClosedSpaceControls = ({ path, status }: { path: string; status: keyof typeof OPENING }) => {
  const { effect, submit } = OPENING[status]
  return (
    <>
      <p className={body}>{effect}</p>
      <StatusForm space={path} status="active" className="space-y-3">
        {status !== 'draft' && (
          <label className="flex gap-2 text-sm">
            <input className="mt-1 size-4 shrink-0" type="checkbox" required />
            Ho controllato partecipanti, agenti e cronologia condivisa.
          </label>
        )}
        <button type="submit" className="button primary min-h-10">
          {submit} <ArrowRight />
        </button>
      </StatusForm>
    </>
  )
}

export const SpaceState = ({ space: { status, path }, openTasks }: { space: Space; openTasks: number }) => (
  <Panel className="space-y-4 p-5 sm:p-6">
    <h2 className={subheading}>Stato dello spazio · {spaceState[status]}</h2>
    {status === 'active' ? <OpenSpaceControls path={path} openTasks={openTasks} /> : <ClosedSpaceControls path={path} status={status} />}
  </Panel>
)

type Roster = Awaited<ReturnType<typeof roster>>
type Person = Roster['people'][number]
type Connection = Roster['connections'][number]

const connectionState = ({ authorized, enabled, seen, write }: Connection): string => {
  if (authorized) {
    const contact = seen ? `Ultimo contatto · ${formatDate(seen)}` : 'In attesa del primo contatto'
    return `${contact} · ${write ? 'Scrittura' : 'Sola lettura'}`
  }
  return enabled ? 'Serve un nuovo consenso' : 'Disabilitata'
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

const REMOVED = [
  'Perde subito l’accesso a tutti i canali dello spazio, anche privati. I suoi agenti in questo spazio vengono scollegati.',
  'I suoi messaggi programmati e quelli dei suoi agenti vengono annullati.',
  'I task aperti, suoi, dei suoi agenti e quelli che ha dato agli agenti interni, restano senza responsabile. Li trovi in questa pagina.',
  'Le decisioni che ha chiesto vengono ritirate. Le decisioni in attesa di una sua risposta vanno chieste di nuovo.',
  'Messaggi e risultati restano, con il suo nome.',
  'L’account e gli altri suoi spazi non cambiano.',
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
          effects={REMOVED}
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

export const Invitations = async ({ space }: { space: Space }) => {
  const active = space.status === 'active'
  const [invitations, firstContact] = await Promise.all([spaceInvitations(space.id), firstContactEmail(space)])
  const prepared = active ? null : firstContact
  const now = new Date()
  return (
    <>
      {active && (
        <Panel className="space-y-4 p-5 sm:p-6">
          <h2 className={`flex items-center gap-2 ${subheading}`}>
            <UserPlus className="text-primary" size={18} />
            Invita una persona
          </h2>
          <InviteForm space={{ id: space.id, name: space.name, path: space.path, side: space.side }} email={firstContact ?? undefined} />
        </Panel>
      )}
      {(prepared !== null || invitations.length > 0) && (
        <Panel className="p-5 sm:p-6">
          <h2 className={`mb-2 ${subheading}`}>Inviti</h2>
          <ul className="divide-y">
            {prepared !== null && (
              <li className="space-y-0.5 py-3 text-sm">
                <p className="font-medium wrap-anywhere">{prepared}</p>
                <p className="text-muted-foreground text-[13px]">Preparato · {SIDE_NAME.client}</p>
              </li>
            )}
            {invitations.map((invitation) => {
              const { id, email, side, status, sentAt, expiresAt } = invitation
              const pending = status === 'pending'
              const expired = expiresAt <= now
              const resendLabel = sentAt ? 'Reinvia' : 'Riprova invio'
              return (
                <InvitationEntry
                  key={email}
                  space={space.path}
                  invitation={id}
                  email={email}
                  detail={`${invitationState(invitation, expired)} · ${SIDE_NAME[side]}`}
                  expiry={pending && !expired ? `Scade il ${formatDate(expiresAt)}` : undefined}
                  resend={pending && active ? resendLabel : undefined}
                  revocable={pending && !expired}
                />
              )
            })}
          </ul>
        </Panel>
      )}
    </>
  )
}
