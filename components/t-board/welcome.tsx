import { ArrowRight, Bot, PenLine, Sparkles, X } from 'lucide-react'
import Link from 'next/link'
import { use } from 'react'

import { PersonLine } from '@/components/spaces/person-line'
import { ActionForm } from '@/components/ui/action-form'
import { closeWelcome } from '@/lib/spaces/actions'
import { accessPath, agentSettingsPath } from '@/lib/spaces/routes'
import type { NamedActor } from '@/lib/types'

import { useSpace } from './use-space'

export interface Greeting {
  name: string
  purpose: string
  suggestion: string
  contacts: (NamedActor & { role: string })[]
  mayConnect: boolean
  mayInvite: boolean
}

interface WelcomeProps {
  greeting: Promise<Greeting | null>
  started: boolean
  onWrite: () => void
  onPrepare: (text: string) => void
}

export const Welcome = ({ greeting, started, onWrite, onPrepare }: WelcomeProps) => {
  const space = useSpace()
  const shown = use(greeting)
  if (!shown) {
    return null
  }
  const { name, purpose, suggestion, contacts, mayConnect, mayInvite } = shown
  return (
    <section
      aria-label="Benvenuto"
      className="mx-3 mt-2 max-h-[45dvh] shrink-0 space-y-3 overflow-y-auto rounded-2xl border border-[#d6defd] bg-[#edf1ff] p-4 wrap-anywhere sm:mx-6 sm:p-5"
    >
      <header className="flex items-start justify-between gap-2">
        <h2 className="text-lg font-semibold tracking-tight">Ciao {name}</h2>
        <ActionForm action={closeWelcome.bind(null, { space })}>
          <button type="submit" className="icon-btn" aria-label="Chiudi benvenuto" title="Chiudi benvenuto">
            <X aria-hidden />
          </button>
        </ActionForm>
      </header>
      <p className="text-secondary-foreground text-[15px] leading-relaxed">{purpose}</p>
      {contacts.length > 0 && (
        <div className="space-y-2 rounded-xl bg-white/70 p-3">
          <h3 className="text-sm font-semibold">Chi risponde</h3>
          <ul className="grid gap-2 md:grid-cols-[repeat(auto-fit,minmax(200px,1fr))]">
            {contacts.map((contact) => (
              <li key={contact.handle}>
                <PersonLine person={contact} size="sm" detail={contact.role} />
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="button primary" onClick={onWrite}>
          <PenLine />
          Scrivi tu
        </button>
        {suggestion && !started && (
          <button
            type="button"
            className="button"
            onClick={() => {
              onPrepare(suggestion)
            }}
          >
            <Sparkles />
            Prepara il primo messaggio
          </button>
        )}
        {mayConnect && (
          <Link className="button" href={agentSettingsPath(space)}>
            <Bot />
            Collega il tuo agente
          </Link>
        )}
        {mayInvite && (
          <Link className="button" href={accessPath(space)}>
            Prepara l’invito
            <ArrowRight />
          </Link>
        )}
      </div>
    </section>
  )
}
