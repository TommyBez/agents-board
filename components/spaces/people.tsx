import 'server-only'
import { ChevronRight } from 'lucide-react'
import Link from 'next/link'

import { actors, workspaceSession } from '@/app/spazi/[space]/workspace'
import { ActionForm } from '@/components/ui/action-form'
import { body, link, Panel, subheading } from '@/components/ui/panel'
import { formatDate } from '@/lib/dates'
import { viaPerson } from '@/lib/mentions'
import { setEmailReminders } from '@/lib/spaces/actions'
import { SIDES } from '@/lib/spaces/identity'
import { REMINDER_DELAY_HOURS } from '@/lib/spaces/limits'
import { sideTitle } from '@/lib/spaces/model'
import type { Participant } from '@/lib/spaces/model'
import { remindersAvailable } from '@/lib/spaces/reminders'
import { personPath } from '@/lib/spaces/routes'

import { PARTICIPANT_ROW } from './layouts'
import { PersonLine } from './person-line'

const TasksLink = ({ space, handle }: { space: string; handle: string }) => (
  <Link className={link} href={personPath(space, handle)}>
    Vedi i suoi task
    <span className="sr-only"> · @{handle}</span>
    <ChevronRight size={14} aria-hidden />
  </Link>
)

const roles = ({ handle, manager, contact }: Participant): string =>
  [`@${handle}`, manager && 'Gestore', contact && 'Referente'].filter(Boolean).join(' · ')

const Agent = ({ space, agent }: { space: string; agent: Participant }) => (
  <PersonLine person={agent} size="sm" aside={agent.via === undefined ? undefined : viaPerson(agent.via)}>
    {agent.purpose && <p className="text-foreground">{agent.purpose}</p>}
    <p>
      {agent.canWrite ? 'Può ricevere task' : 'Sola lettura'}
      {agent.seen !== undefined && ` · Ultimo contatto ${formatDate(new Date(agent.seen))}`}
    </p>
    <TasksLink space={space} handle={agent.handle} />
  </PersonLine>
)

const Reminders = ({ space, active }: { space: string; active: boolean }) => (
  <Panel className="flex flex-wrap items-center justify-between gap-4 p-5 sm:p-6">
    <div className="min-w-0 flex-1 basis-64 space-y-1.5">
      <h2 className={subheading}>Promemoria email</h2>
      <p className={body}>Un avviso dopo {REMINDER_DELAY_HOURS} ore, quando un task o una risposta aspetta te.</p>
    </div>
    <ActionForm action={setEmailReminders.bind(null, { space, enabled: !active })}>
      <button type="submit" className="button">
        {active ? 'Disattiva' : 'Attiva'}
      </button>
    </ActionForm>
  </Panel>
)

export const People = async ({ space }: { space: string }) => {
  const [{ space: current, preview }, everyone] = await Promise.all([workspaceSession(space), actors(space)])
  const groups = SIDES.map((side) => ({ side, members: everyone.filter((participant) => participant.side === side) }))
  return (
    <>
      <p className={body}>
        Chi legge i canali pubblici: tutte le persone di questa pagina e i loro agenti, incluse le conversazioni precedenti.
      </p>
      {groups
        .filter(({ members }) => members.length > 0)
        .map(({ side, members }) => (
          <Panel key={side}>
            <h2 className={`border-b p-5 sm:px-6 ${subheading}`}>{sideTitle(side, current.name)}</h2>
            <ul className="divide-y">
              {members
                .filter(({ via }) => via === undefined)
                .toSorted((a, b) => Number(b.kind === 'human') - Number(a.kind === 'human'))
                .map((person) => {
                  const agents = members.filter(({ via }) => via === person.handle)
                  return (
                    <li key={person.handle} className={`space-y-4 ${PARTICIPANT_ROW}`}>
                      {person.kind === 'human' ? (
                        <PersonLine person={person} detail={roles(person)}>
                          <TasksLink space={space} handle={person.handle} />
                        </PersonLine>
                      ) : (
                        <Agent space={space} agent={person} />
                      )}
                      {agents.length > 0 && (
                        <ul className="space-y-4 pl-4 sm:pl-12" aria-label={`Agenti di ${person.name}`}>
                          {agents.map((agent) => (
                            <li key={agent.handle}>
                              <Agent space={space} agent={agent} />
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  )
                })}
            </ul>
          </Panel>
        ))}
      {!preview && remindersAvailable() && <Reminders space={space} active={current.reminders} />}
    </>
  )
}
