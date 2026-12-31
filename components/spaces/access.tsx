import { Archive, ArrowRight, Bot, ChevronRight, Eye, Pause, UserPlus } from 'lucide-react'

import { ActionForm } from '@/components/ui/action-form'
import { body, Panel, subheading } from '@/components/ui/panel'
import { formatDate } from '@/lib/dates'
import { viaPerson } from '@/lib/mentions'
import { appointContact, removeParticipant, setAgentConnection, setMayConnect, startPreview } from '@/lib/spaces/actions'
import { spaceInvitations } from '@/lib/spaces/invitations'
import type { roster } from '@/lib/spaces/manage'
import { SIDE_NAME, sideTitle, spaceState, spaceTitle } from '@/lib/spaces/model'
import type { Space } from '@/lib/spaces/model'

import { InvitationEntry } from './invitation-entry'
import { InviteForm } from './invite'
import { PARTICIPANT_ROW } from './layouts'
import { PersonLine } from './person-line'
import { StatusForm } from './status-form'

const SCHEDULES_CANCELED = 'Scheduled messages are canceled and don’t come back when the space reopens.'

export const ClientPreview = ({ path }: { path: string }) => (
  <div className="shrink-0">
    <ActionForm action={startPreview.bind(null, { space: path })}>
      <button type="submit" className="button">
        <Eye />
        View as client
      </button>
    </ActionForm>
  </div>
)

const OpenSpaceControls = ({ path, openTasks }: { path: string; openTasks: number }) => (
  <>
    <div className="flex flex-wrap items-start gap-2">
      <StatusForm
        space={path}
        status="paused"
        className="space-y-2"
        acknowledge={false}
        confirm={`Suspend access and notifications for both sides. Tasks already started elsewhere can continue. ${SCHEDULES_CANCELED}`}
      >
        <button type="submit" className="button">
          <Pause />
          Suspend space
        </button>
      </StatusForm>
      {openTasks === 0 && (
        <StatusForm
          space={path}
          status="archived"
          className="space-y-2"
          confirm={`Close the space and revoke invitations and connections. The history is kept. ${SCHEDULES_CANCELED}`}
        >
          <button type="submit" className="button text-destructive">
            <Archive />
            Archive space
          </button>
        </StatusForm>
      )}
    </div>
    {openTasks > 0 && (
      <p className={body}>To archive, finish or cancel {openTasks === 1 ? 'the open task' : `the ${openTasks} open tasks`}.</p>
    )}
  </>
)

const OPENING: Record<Exclude<Space['status'], 'active'>, { effect?: string; submit: string }> = {
  draft: { submit: 'Activate space' },
  paused: { effect: 'Reactivating restores valid access.', submit: 'Reactivate space' },
  archived: { effect: 'Old connections will stay disabled.', submit: 'Reactivate space' },
}

const ClosedSpaceControls = ({ path, status }: { path: string; status: keyof typeof OPENING }) => {
  const { effect, submit } = OPENING[status]
  return (
    <>
      {effect !== undefined && <p className={body}>{effect}</p>}
      <StatusForm space={path} status="active" className="space-y-3">
        {status === 'archived' && (
          <label className="flex gap-2 text-sm">
            <input className="mt-1 size-4 shrink-0" type="checkbox" required />
            I’ve checked participants, agents and shared history.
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
    <h3 className={subheading}>Space status · {spaceState[status]}</h3>
    {status === 'active' ? <OpenSpaceControls path={path} openTasks={openTasks} /> : <ClosedSpaceControls path={path} status={status} />}
  </Panel>
)

type Roster = Awaited<ReturnType<typeof roster>>
type Person = Roster['people'][number]
type Connection = Roster['connections'][number]

const connectionState = ({ authorized, enabled, seen, write }: Connection): string => {
  if (authorized) {
    const contact = seen ? `Last contact · ${formatDate(seen)}` : 'Waiting for first contact'
    return `${contact} · ${write ? 'Read and write' : 'Read only'}`
  }
  return enabled ? 'New consent needed' : 'Disabled'
}

const ownerLabel = (person: Person): string => (person.handle === null ? person.email : viaPerson(person.handle))

const AgentConnection = ({ space, person, connection }: { space: Space; person: Person; connection: Connection }) => {
  const { clientId, name, enabled } = connection
  return (
    <li className={`flex flex-wrap items-center justify-between gap-3 text-sm ${PARTICIPANT_ROW}`}>
      <div className="min-w-0 flex-1 basis-44">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-semibold">
          <Bot size={17} aria-hidden className="shrink-0" />
          <span className="wrap-anywhere">{name}</span>
          <span className="text-muted-foreground text-xs font-normal wrap-anywhere">{ownerLabel(person)}</span>
        </p>
        <p className="text-muted-foreground mt-1 text-xs">{connectionState(connection)}</p>
      </div>
      {person.canConnect && space.status === 'active' && (
        <ActionForm
          action={setAgentConnection.bind(null, { space: space.path, person: person.id, client: clientId, enabled: !enabled })}
          className="space-y-2"
          acknowledge={false}
          confirm={enabled ? 'Revoke access, notifications and scheduled messages. Assigned work stays open.' : undefined}
        >
          <button type="submit" className="button small">
            {enabled ? 'Revoke agent' : 'Enable agent'}
          </button>
        </ActionForm>
      )}
    </li>
  )
}

export const ConnectedAgents = ({ space, people, connections }: { space: Space; people: Person[]; connections: Connection[] }) => {
  const byId = new Map(people.map((person) => [person.id, person]))
  const entries = connections.flatMap((connection) => {
    const person = byId.get(connection.userId)
    return person === undefined ? [] : [{ connection, person }]
  })
  if (entries.length === 0) {
    return null
  }
  return (
    <Panel>
      <h3 className={`border-b p-5 sm:px-6 ${subheading}`}>Connected agents</h3>
      <ul className="divide-y">
        {entries.map(({ connection, person }) => (
          <AgentConnection key={`${connection.userId}:${connection.clientId}`} space={space} person={person} connection={connection} />
        ))}
      </ul>
    </Panel>
  )
}

const REMOVED = [
  'Loses access to all the space’s channels right away, including private ones. Their agents in this space are disconnected.',
  'Their scheduled messages and those of their agents are canceled.',
  'Open tasks assigned to this person or their agents, and those they gave to internal agents, become unassigned.',
  'Decisions they requested are withdrawn. Decisions waiting for their answer must be requested again.',
  'Messages and results stay in their name.',
]

const ManageAccess = ({ space, person }: { space: Space; person: Person }) => {
  const target = { space: space.path, person: person.id }
  return (
    <details className="text-sm">
      <summary className="text-primary inline-flex min-h-8 items-center gap-1 font-medium">
        Manage access <ChevronRight size={14} />
      </summary>
      <div className="mt-2 flex flex-col items-start gap-2">
        {person.side === 'client' && !person.contact && (
          <ActionForm
            action={appointContact.bind(null, target)}
            className="space-y-2"
            acknowledge={false}
            confirm="Pending decisions will need to be requested again."
          >
            <button type="submit" className="button small">
              Appoint contact
            </button>
          </ActionForm>
        )}
        <ActionForm
          action={setMayConnect.bind(null, { ...target, allowed: !person.canConnect })}
          className="space-y-2"
          acknowledge={false}
          confirm={
            person.canConnect ? 'Revokes all their agents and cancels their scheduled messages. The person keeps access.' : undefined
          }
        >
          <button type="submit" className="button small">
            {person.canConnect ? 'Disable connections' : 'Allow connections'}
          </button>
        </ActionForm>
        <ActionForm
          action={removeParticipant.bind(null, target)}
          className="space-y-2"
          effects={REMOVED}
          confirm={`Remove ${person.handle === null ? person.email : `@${person.handle}`} from ${spaceTitle(space)}`}
        >
          <button type="submit" className="button small text-destructive">
            Remove from space
          </button>
        </ActionForm>
      </div>
    </details>
  )
}

const activeRole = ({ owner, contact, handle }: Person): string => {
  if (owner) {
    return 'Manager and contact'
  }
  if (contact) {
    return 'Client contact'
  }
  return handle === null ? 'Profile to complete' : 'Participant'
}

const roleOf = (person: Person): string => (person.suspended ? `${activeRole(person)} · Suspended` : activeRole(person))

export const Participants = ({ space, people, inviting }: { space: Space; people: Person[]; inviting: boolean }) => (
  <Panel>
    <div className="border-b p-5 sm:p-6">
      <h3 className={subheading}>Participants</h3>
      {space.status === 'active' && (
        <details open={inviting} className="mt-2 sm:-mt-8">
          <summary className="button primary ml-auto w-fit cursor-pointer list-none">
            <UserPlus size={16} />
            Invite person
          </summary>
          <div className="mt-4">
            <InviteForm space={{ id: space.id, name: space.name, path: space.path, side: space.side }} />
          </div>
        </details>
      )}
    </div>
    <ul className="divide-y">
      {people.map((person) => (
        <li key={person.id} className={`space-y-3 ${PARTICIPANT_ROW}`}>
          <PersonLine
            person={{ name: person.handle === null ? person.email : person.name, handle: person.handle ?? person.email, kind: 'human' }}
            aside={sideTitle(person.side, space.name)}
            detail={roleOf(person)}
          />
          {!person.owner && <ManageAccess space={space} person={person} />}
        </li>
      ))}
    </ul>
  </Panel>
)

type Invitation = Awaited<ReturnType<typeof spaceInvitations>>[number]

const invitationState = ({ status, sentAt }: Invitation, expired: boolean): string => {
  if (status === 'canceled') {
    return 'Revoked'
  }
  if (status === 'accepted') {
    return 'Accepted'
  }
  if (expired) {
    return 'Expired'
  }
  return sentAt ? 'Sent' : 'Sending not confirmed'
}

export const Invitations = async ({ space }: { space: Space }) => {
  const active = space.status === 'active'
  const invitations = await spaceInvitations(space.id)
  const now = new Date()
  return (
    invitations.length > 0 && (
      <Panel className="p-5 sm:p-6">
        <h3 className={`mb-2 ${subheading}`}>Invitations</h3>
        <ul className="divide-y">
          {invitations.map((invitation) => {
            const { id, email, side, status, sentAt, expiresAt } = invitation
            const pending = status === 'pending'
            const expired = expiresAt <= now
            const resendLabel = sentAt ? 'Resend' : 'Try sending again'
            return (
              <InvitationEntry
                key={email}
                space={space.path}
                invitation={id}
                email={email}
                detail={`${invitationState(invitation, expired)} · ${SIDE_NAME[side]}`}
                expiry={pending && !expired ? `Expires on ${formatDate(expiresAt)}` : undefined}
                resend={pending && active ? resendLabel : undefined}
                revocable={pending && !expired}
              />
            )
          })}
        </ul>
      </Panel>
    )
  )
}
