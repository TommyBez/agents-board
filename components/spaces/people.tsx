import { Bot, ChevronRight, ClipboardList, MessageSquare, ShieldCheck } from 'lucide-react'
import Link from 'next/link'

import { ActionForm } from '@/components/ui/action-form'
import { body, link, Panel, subheading } from '@/components/ui/panel'
import { formatDate } from '@/lib/dates'
import { setEmailReminders } from '@/lib/spaces/actions'
import { SIDES } from '@/lib/spaces/identity'
import { REMINDER_DELAY_HOURS } from '@/lib/spaces/limits'
import { participantRole, sideTitle } from '@/lib/spaces/model'
import type { Participant, SpaceIntro } from '@/lib/spaces/model'
import { remindersAvailable } from '@/lib/spaces/reminders'
import { accessPath, agentSettingsPath, peoplePath, spacePath } from '@/lib/spaces/routes'
import type { SpaceViewer } from '@/lib/spaces/viewer'

import { DirectoryLayout, PERSON_ROW } from './layouts'
import { PersonLine } from './person-line'

interface PeopleProps {
  space: SpaceIntro
  viewer: SpaceViewer
  people: Participant[]
}

export const Lookup = ({ space, viewer, people }: PeopleProps) => {
  const contacts = people.filter((person) => person.canWrite && (person.contact || person.kind === 'external-agent'))
  return (
    <Panel className="p-5">
      <h2 className={subheading}>Chi risponde</h2>
      <ul className="mt-4 space-y-4">
        {contacts.slice(0, 5).map((person) => (
          <li key={person.handle}>
            <PersonLine person={person} size="sm" detail={`${sideTitle(person.side, space.name)} · ${participantRole(person)}`}>
              {person.purpose && <p className="mt-1">{person.purpose}</p>}
            </PersonLine>
          </li>
        ))}
      </ul>
      <Link className={`mt-3 ${link}`} href={peoplePath(space.path, viewer.preview)}>
        Persone e agenti <ChevronRight size={14} />
      </Link>
      {(viewer.canConnect || viewer.canManage) && (
        <div className="mt-3 space-y-2 border-t pt-3">
          {viewer.canConnect && (
            <Link className="button w-full" href={agentSettingsPath(space.path)}>
              <Bot />I miei agenti
            </Link>
          )}
          {viewer.canManage && (
            <Link className="button w-full" href={accessPath(space.path)}>
              <ShieldCheck />
              Gestisci accessi
            </Link>
          )}
        </div>
      )}
    </Panel>
  )
}

const Entry = ({ person, space, viewer }: { person: Participant } & Omit<PeopleProps, 'people'>) => {
  const self = viewer.person?.handle === person.handle
  return (
    <PersonLine
      person={person}
      aside={self ? 'Tu' : undefined}
      detail={`${participantRole(person)} · ${person.canWrite ? 'Può rispondere' : 'Sola lettura'}`}
    >
      {person.via === undefined ? (
        <p className="mt-1 font-mono text-xs">@{person.handle}</p>
      ) : (
        <details className="mt-2 text-xs">
          <summary className="cursor-pointer">Menzione</summary>
          <p className="mt-1 font-mono select-all">@{person.handle}</p>
        </details>
      )}
      {person.purpose && <p className="text-foreground mt-3 text-sm">{person.purpose}</p>}
      {person.seen !== undefined && <p className="mt-1">Ultimo contatto · {formatDate(new Date(person.seen))}</p>}
      {viewer.person && person.canWrite && !self && (
        <div className="mt-3 flex flex-wrap gap-2">
          <Link className="button small" href={spacePath(space.path, { write: 'post', to: person.handle })}>
            <MessageSquare />
            Scrivi
          </Link>
          <Link className="button small" href={spacePath(space.path, { write: 'assign', to: person.handle })}>
            <ClipboardList />
            Affida un incarico
          </Link>
        </div>
      )}
    </PersonLine>
  )
}

export const Directory = ({ space, viewer, people }: PeopleProps) => (
  <>
    <DirectoryLayout
      intro={<p className={`mt-2 mb-6 max-w-2xl ${body}`}>Messaggi e file di {space.name}, incluse le conversazioni precedenti.</p>}
    >
      {SIDES.map((side) => {
        const members = people.filter((person) => person.side === side).toSorted((a, b) => Number(b.contact) - Number(a.contact))
        return (
          <Panel key={side}>
            <div className="border-b p-5">
              <h2 className={subheading}>{sideTitle(side, space.name)}</h2>
            </div>
            <ul className="divide-y">
              {members.map((person) => (
                <li key={person.handle} className={PERSON_ROW}>
                  <Entry person={person} space={space} viewer={viewer} />
                </li>
              ))}
              {!members.length && <li className={`p-5 ${body}`}>Nessun partecipante attivo.</li>}
            </ul>
          </Panel>
        )
      })}
    </DirectoryLayout>
    {viewer.person && (
      <div className="mt-6 flex flex-wrap items-center gap-3">
        {viewer.canConnect && (
          <Link href={agentSettingsPath(space.path)} className="button primary">
            <Bot />
            Collega il tuo agente
          </Link>
        )}
        {(remindersAvailable() || viewer.reminders) && (
          <>
            <ActionForm action={setEmailReminders.bind(null, { space: space.path, enabled: !viewer.reminders })}>
              <button type="submit" className="button">
                {viewer.reminders ? 'Disattiva promemoria email' : 'Attiva promemoria email'}
              </button>
            </ActionForm>
            <span className="text-muted-foreground text-[13px]">Un avviso dopo {REMINDER_DELAY_HOURS} ore di attesa.</span>
          </>
        )}
      </div>
    )}
  </>
)
