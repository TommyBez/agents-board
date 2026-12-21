import { ArrowRight, Bot, ChevronRight, ClipboardList, PenLine, UsersRound, X } from 'lucide-react'
import Link from 'next/link'
import type { ReactNode } from 'react'

import { ActionForm } from '@/components/ui/action-form'
import { closeWelcome } from '@/lib/spaces/actions'
import type { Side } from '@/lib/spaces/identity'
import { participantRole } from '@/lib/spaces/model'
import type { Participant, SpaceIntro } from '@/lib/spaces/model'
import { accessPath, agentSettingsPath, peoplePath, spacePath } from '@/lib/spaces/routes'
import type { SpaceViewer } from '@/lib/spaces/viewer'

import { heading } from './panel'
import { PersonLine } from './person-line'

export type AgentConnection = 'new' | 'consent' | 'waiting' | 'seen'

const CONNECT: Record<AgentConnection, string> = {
  new: 'Collega il tuo agente',
  consent: 'Riprendi il collegamento',
  waiting: 'Verifica abilitazione',
  seen: 'I miei agenti',
}

export const introduction = (side: Side, people: Participant[]) => {
  const other = people.filter((person) => person.side !== side && person.canWrite)
  const contact = other.find((person) => person.contact)
  const agent = other.find((person) => person.kind === 'external-agent')
  return { agent, contact, first: agent ?? contact ?? other.at(0) }
}

interface WelcomeProps {
  space: SpaceIntro
  viewer: SpaceViewer
  people: Participant[]
  connection: AgentConnection
  children?: ReactNode
}

export const Welcome = ({ space, viewer, people, connection, children }: WelcomeProps) => {
  const { person, canConnect, canManage } = viewer
  const { contact, agent, first } = introduction(viewer.side, people)
  const prepare = connection === 'seen' && Boolean(first)
  const team = [contact, agent].filter((member) => member !== undefined)
  return (
    <section className="relative isolate overflow-hidden rounded-[22px] border border-[#d6defd] bg-[#edf1ff] px-5 py-5 sm:px-8 sm:py-7">
      <div
        aria-hidden
        className="text-primary/20 pointer-events-none absolute top-1/2 -right-5 -z-10 hidden h-72 w-[33%] -translate-y-[42%] overflow-hidden md:block"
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
        <Link
          className="inline-flex min-h-9 items-center gap-1.5 text-[13px] font-semibold text-[#2947c1] hover:underline"
          href={peoplePath(space.path, viewer.preview)}
        >
          <UsersRound aria-hidden size={16} className="shrink-0" />
          {space.name}
          <ChevronRight className="size-3.5 shrink-0" aria-hidden />
        </Link>
        {person && (
          <div className="flex items-center gap-1">
            <ActionForm action={closeWelcome.bind(null, { space: space.path })}>
              <button type="submit" className="icon-btn" aria-label="Chiudi benvenuto">
                <X aria-hidden />
              </button>
            </ActionForm>
          </div>
        )}
      </header>
      <div className="max-w-[660px] space-y-3.5 md:max-w-[72%]">
        <h1 className={heading}>{person ? `Ciao ${person.firstName}` : 'Benvenuto nello spazio'}</h1>
        <p className="text-secondary-foreground text-[15px] leading-relaxed">{space.purpose}</p>
        {team.length > 0 && (
          <ul className="grid gap-3 rounded-xl border border-white/60 bg-white/70 p-3.5 md:grid-cols-[repeat(auto-fit,minmax(210px,1fr))]">
            {team.map((member) => (
              <li key={member.handle}>
                <PersonLine person={member} aside={participantRole(member)} detail={member.purpose} />
              </li>
            ))}
          </ul>
        )}
        {person ? (
          <div className="flex flex-wrap items-center gap-2 pt-2 max-sm:[&>a]:w-full max-sm:[&>a]:justify-center">
            {canManage && !first && (
              <Link className="button primary min-h-11" href={accessPath(space.path)}>
                Prepara l’invito <ArrowRight />
              </Link>
            )}
            {canConnect && (
              <Link
                className={first ? 'button primary min-h-11' : 'button min-h-11'}
                href={prepare ? spacePath(space.path, { write: 'assign' }) : agentSettingsPath(space.path)}
              >
                {prepare ? <ClipboardList /> : <Bot />}
                {prepare ? 'Prepara il primo incarico' : CONNECT[connection]}
                <ArrowRight />
              </Link>
            )}
            {first && (
              <Link
                className={canConnect ? 'button min-h-11' : 'button primary min-h-11'}
                href={spacePath(space.path, { write: 'post', example: true })}
              >
                <PenLine />
                Scrivi tu
              </Link>
            )}
            {children}
          </div>
        ) : (
          <div className="rounded-xl bg-white/70 p-4 text-sm">
            <strong>Messaggio suggerito</strong>
            <p className="mt-1">{space.example}</p>
          </div>
        )}
      </div>
    </section>
  )
}
