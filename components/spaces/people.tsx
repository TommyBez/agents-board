import { Bot, ChevronRight, ClipboardList, MessageSquare, ShieldCheck } from 'lucide-react'
import Link from 'next/link'

import type { SpacePageProps } from '@/app/spazi/[space]/space'
import { spaceRoute, spaceSession } from '@/app/spazi/[space]/space'
import { ActionButton } from '@/components/ui/action-form'
import { ButtonLink } from '@/components/ui/button'
import { formatDate } from '@/lib/dates'
import type { SessionMember } from '@/lib/session'
import { setEmailReminders } from '@/lib/spaces/actions'
import { SIDES } from '@/lib/spaces/identity'
import { REMINDER_DELAY_HOURS } from '@/lib/spaces/limits'
import { participantRole, sideTitle } from '@/lib/spaces/model'
import type { Participant, Space } from '@/lib/spaces/model'
import { remindersAvailable } from '@/lib/spaces/reminders'
import { accessPath, agentSettingsPath, peoplePath, spacePath } from '@/lib/spaces/routes'

import { DirectoryLayout, PERSON_ROW, body, link, Panel, subheading } from './layouts'
import { PersonLine } from './person-line'

interface Reader {
  space: Space
  me: SessionMember | null
}

export const Lookup = async ({ space, me, people }: Reader & { people: Promise<Participant[]> }) => {
  const everyone = await people
  const contacts = everyone.filter((person) => person.canWrite && (person.contact || person.kind === 'external-agent'))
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
      <Link className={`mt-3 ${link}`} href={peoplePath(space.path, me === null)}>
        Persone e agenti <ChevronRight size={14} />
      </Link>
      {(space.canConnect || space.manager) && (
        <div className="mt-3 space-y-2 border-t pt-3">
          {space.canConnect && <ButtonLink icon={Bot} label="I miei agenti" className="w-full" href={agentSettingsPath(space.path)} />}
          {space.manager && <ButtonLink icon={ShieldCheck} label="Gestisci accessi" className="w-full" href={accessPath(space.path)} />}
        </div>
      )}
    </Panel>
  )
}

const Entry = ({ person, space, me }: Reader & { person: Participant }) => {
  const self = me?.handle === person.handle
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
      {me && person.canWrite && !self && (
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

export const Directory = async (props: SpacePageProps) => {
  const { path, thread, query } = await spaceRoute(props)
  const { space, actor, me } = await spaceSession(path, query.preview, thread)
  const people = await actor.people()
  return (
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
                    <Entry person={person} space={space} me={me} />
                  </li>
                ))}
                {!members.length && <li className={`p-5 ${body}`}>Nessun partecipante attivo.</li>}
              </ul>
            </Panel>
          )
        })}
      </DirectoryLayout>
      {me && (
        <div className="mt-6 flex flex-wrap items-center gap-3">
          {space.canConnect && (
            <ButtonLink icon={Bot} label="Collega il tuo agente" href={agentSettingsPath(space.path)} className="primary" />
          )}
          {(remindersAvailable() || space.reminders) && (
            <>
              <ActionButton
                action={setEmailReminders.bind(null, { space: space.path, enabled: !space.reminders })}
                label={space.reminders ? 'Disattiva promemoria email' : 'Attiva promemoria email'}
              />
              <span className="text-muted-foreground text-[13px]">Un avviso dopo {REMINDER_DELAY_HOURS} ore di attesa.</span>
            </>
          )}
        </div>
      )}
    </>
  )
}
