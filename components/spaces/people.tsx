import Link from 'next/link'
import { ArrowRight, Bot, ChevronRight, ClipboardList, MessageSquare, PenLine, ShieldCheck, UsersRound, X } from 'lucide-react'
import { AuthorAvatar } from '@/components/t-board/author'
import { formatDate } from '@/lib/accounts/dates'
import { remindersAvailable } from '@/lib/spaces/reminders'
import { sideTitle, spacePath, type Participant, type Space } from '@/lib/spaces/model'
import { KeepCurrent, SpaceForm } from './controls'
import { body, heading, link, Panel, settingsLink, subheading } from './frame'

interface PeopleProps {
  space: Space
  people: Participant[]
  preview: boolean
}
export function introduction(space: Space, people: Participant[]) {
  const other = people.filter((p) => p.side !== space.side && p.canWrite)
  const contact = other.find((p) => p.contact)
  const agent = other.find((p) => p.kind === 'external-agent')
  return { agent, contact, first: agent ?? contact ?? other[0] }
}

export function Welcome({
  space,
  people,
  preview,
  name,
  connection,
  standalone,
}: { standalone: boolean; name: string; connection: 'new' | 'consent' | 'seen' | 'waiting' } & PeopleProps) {
  const { contact, agent, first } = introduction(space, people)
  const prepare = connection === 'seen' && !!first
  const url = spacePath(space.path)
  const directory = url + '?vista=persone' + (preview ? '&anteprima=1' : '')
  const team = [contact, agent].filter((person): person is Participant => !!person)
  return (
    <section className="relative isolate overflow-hidden rounded-[22px] border border-[#d6defd] bg-[#edf1ff] px-5 py-5 sm:px-8 sm:py-7">
      <div
        aria-hidden
        className="pointer-events-none absolute -right-5 top-1/2 -z-10 hidden h-72 w-[33%] -translate-y-[42%] overflow-hidden text-primary/20 md:block"
      >
        <svg viewBox="0 0 300 260" className="size-full" fill="none" stroke="currentColor" strokeWidth="1.5">
          <circle cx="168" cy="142" r="115" />
          <circle cx="168" cy="142" r="87" />
          <circle cx="168" cy="142" r="60" />
          <path d="M56 185 Q78 72 220 107 T310 220" strokeDasharray="4 5" stroke="#6884ed" />
          <circle cx="80" cy="134" r="6" fill="#3655d8" />
          <circle cx="246" cy="63" r="6" fill="#8095ff" />
          <g transform="translate(104 113) rotate(-8)">
            <rect width="68" height="50" rx="14" fill="#fff" />
            <path d="M16 19H52 M16 31H39" stroke="#3655d8" strokeWidth="4" strokeLinecap="round" />
          </g>
          <g transform="translate(159 140) rotate(9)">
            <rect width="74" height="54" rx="15" fill="#3655d8" />
            <path d="M18 20H54 M18 32H41" stroke="white" strokeWidth="4" strokeLinecap="round" />
          </g>
        </svg>
      </div>
      <header className="mb-3 flex items-start justify-between gap-2">
        <Link className="inline-flex min-h-9 items-center gap-1.5 text-[13px] font-semibold text-[#2947c1] hover:underline" href={directory}>
          <UsersRound aria-hidden size={16} className="shrink-0" />
          {space.name} × Studio
          <ChevronRight className="size-3.5 shrink-0" aria-hidden />
        </Link>
        {!preview && (
          <div className="flex items-center gap-1">
            {standalone && <KeepCurrent path={space.path} />}
            <SpaceForm intent="welcome" path={space.path}>
              <button className="icon-btn" aria-label="Chiudi benvenuto">
                <X aria-hidden />
              </button>
            </SpaceForm>
          </div>
        )}
      </header>
      <div className="max-w-[660px] space-y-3.5 md:max-w-[72%]">
        <h1 className={heading}>{preview ? 'Benvenuto nello spazio' : `Ciao ${name}`}</h1>
        <p className="text-[15px] leading-relaxed text-secondary-foreground">{space.purpose}</p>
        {team.length > 0 && (
          <ul className="grid gap-3 rounded-xl border border-white/60 bg-white/70 p-3.5 md:grid-cols-[repeat(auto-fit,minmax(210px,1fr))]">
            {team.map((person) => (
              <li key={person.handle} className="flex items-center gap-3">
                <AuthorAvatar {...person} />
                <div className="min-w-0 text-[13px] text-muted-foreground">
                  <div className="flex flex-wrap items-baseline gap-x-1.5">
                    <strong className="text-sm font-semibold text-foreground">{person.name}</strong>
                    <span>{person.via ? 'Agente di @' + person.via : 'Referente'}</span>
                  </div>
                  {person.purpose && <p className="mt-0.5">{person.purpose}</p>}
                </div>
              </li>
            ))}
          </ul>
        )}
        {preview ? (
          <div className="rounded-xl bg-white/70 p-4 text-sm">
            <strong>Messaggio suggerito</strong>
            <p className="mt-1">{space.example}</p>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2 pt-2 max-sm:[&>a]:w-full max-sm:[&>a]:justify-center">
            {space.manager && !first && (
              <Link className="button primary min-h-11" href={url + '/accessi'}>
                Prepara l’invito <ArrowRight />
              </Link>
            )}
            {space.canConnect && (
              <Link
                className={first ? 'button primary min-h-11' : 'button min-h-11'}
                href={prepare ? url + '?scrivi=incarico#scrivi' : settingsLink(space)}
              >
                {prepare ? <ClipboardList /> : <Bot />}
                {prepare
                  ? 'Prepara il primo incarico'
                  : connection === 'seen'
                    ? 'I miei agenti'
                    : connection === 'new'
                      ? 'Collega il tuo agente'
                      : connection === 'waiting'
                        ? 'Verifica abilitazione'
                        : 'Riprendi il collegamento'}
                <ArrowRight />
              </Link>
            )}
            {first && (
              <Link
                className={space.canConnect ? 'button min-h-11' : 'button primary min-h-11'}
                href={url + '?scrivi=messaggio&esempio=1#scrivi'}
              >
                <PenLine />
                Scrivi tu
              </Link>
            )}
            {standalone && first && !prepare && (
              <Link className={link + ' min-h-10 px-1'} href={url + '?scrivi=incarico#scrivi'}>
                <ClipboardList className="size-4" aria-hidden /> Affida un incarico
              </Link>
            )}
          </div>
        )}
      </div>
    </section>
  )
}

export function Lookup({ people, space, preview }: { people: Participant[]; space: Space; preview: boolean }) {
  const url = spacePath(space.path)
  const contacts = people.filter((p) => p.contact || p.kind === 'external-agent')
  return (
    <Panel className="p-5">
      <h2 className={subheading}>Chi risponde</h2>
      <ul className="mt-4 space-y-4">
        {contacts
          .filter((p) => p.canWrite)
          .slice(0, 5)
          .map((p) => (
            <li className="flex items-start gap-2.5" key={p.handle}>
              <AuthorAvatar {...p} size="sm" />
              <div className="min-w-0 text-[13px] leading-relaxed text-muted-foreground">
                <p className="font-semibold text-foreground">{p.name}</p>
                {sideTitle(p.side, space.name)} · {p.via ? 'Agente via @' + p.via : 'Referente'}
                {p.purpose && <p className="mt-1">{p.purpose}</p>}
              </div>
            </li>
          ))}
      </ul>
      <Link className={'mt-3 ' + link} href={url + '?vista=persone' + (preview ? '&anteprima=1' : '')}>
        Persone e agenti <ChevronRight size={14} />
      </Link>
      {!preview && (
        <div className="mt-3 space-y-2 border-t pt-3">
          {space.canConnect && (
            <Link className="button w-full" href={settingsLink(space)}>
              <Bot />I miei agenti
            </Link>
          )}
          {space.manager && (
            <Link className="button w-full" href={url + '/accessi'}>
              <ShieldCheck />
              Gestisci accessi
            </Link>
          )}
        </div>
      )}
    </Panel>
  )
}

export function Directory({ people, space, preview, viewer }: PeopleProps & { viewer: string }) {
  const url = spacePath(space.path)
  return (
    <>
      <h1 className={heading}>Chi può leggere</h1>
      <p className={'mb-6 mt-2 max-w-2xl ' + body}>Messaggi e file di {space.name} × Studio, incluse le conversazioni precedenti.</p>
      <div className="grid items-start gap-5 lg:grid-cols-2">
        {(['studio', 'client'] as const).map((side) => (
          <Panel key={side}>
            <div className="border-b p-5">
              <h2 className={subheading}>{sideTitle(side, space.name)}</h2>
            </div>
            <ul className="divide-y">
              {people
                .filter((p) => p.side === side)
                .sort((a, b) => Number(b.contact) - Number(a.contact))
                .map((p) => (
                  <li key={p.handle} className="p-5">
                    <div className="flex items-start gap-3">
                      <AuthorAvatar {...p} />
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold">
                          {p.name}
                          {!preview && viewer === p.handle ? ' · Tu' : ''}
                        </p>
                        <p className={body}>
                          {p.via ? 'Agente via @' + p.via : p.contact ? 'Referente' : 'Partecipante'} ·{' '}
                          {p.canWrite ? 'Può rispondere' : 'Sola lettura'}
                        </p>
                        {p.via ? (
                          <details className="mt-2 text-xs text-muted-foreground">
                            <summary className="cursor-pointer">Menzione</summary>
                            <p className="mt-1 font-mono select-all">@{p.handle}</p>
                          </details>
                        ) : (
                          <p className="mt-1 font-mono text-xs text-muted-foreground">@{p.handle}</p>
                        )}
                        {p.purpose && <p className="mt-3 text-sm">{p.purpose}</p>}
                        {p.seen && <p className="mt-1 text-[13px] text-muted-foreground">Ultimo contatto · {formatDate(new Date(p.seen))}</p>}
                        {!preview && p.canWrite && p.handle !== viewer && (
                          <div className="mt-3 flex flex-wrap gap-2">
                            <Link className="button small" href={url + '?scrivi=messaggio&a=' + encodeURIComponent(p.handle) + '#scrivi'}>
                              <MessageSquare />
                              Scrivi
                            </Link>
                            <Link className="button small" href={url + '?scrivi=incarico&a=' + encodeURIComponent(p.handle) + '#scrivi'}>
                              <ClipboardList />
                              Affida un incarico
                            </Link>
                          </div>
                        )}
                      </div>
                    </div>
                  </li>
                ))}
              {!people.some((p) => p.side === side) && <li className={'p-5 ' + body}>Nessun partecipante attivo.</li>}
            </ul>
          </Panel>
        ))}
      </div>
      {!preview && (
        <div className="mt-6 flex flex-wrap items-center gap-3">
          {space.canConnect && (
            <Link href={settingsLink(space)} className="button primary">
              <Bot />
              Collega il tuo agente
            </Link>
          )}
          {(remindersAvailable() || space.reminders) && (
            <>
              <SpaceForm intent="reminders" path={space.path} values={{ state: space.reminders ? 'stop' : 'enable' }}>
                <button className="button">{space.reminders ? 'Disattiva promemoria email' : 'Attiva promemoria email'}</button>
              </SpaceForm>
              <span className="text-[13px] text-muted-foreground">Un avviso dopo 24 ore di attesa.</span>
            </>
          )}
        </div>
      )}
    </>
  )
}
