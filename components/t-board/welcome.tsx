import { X } from 'lucide-react'
import { use } from 'react'

import { PersonLine } from '@/components/spaces/person-line'
import { ActionForm } from '@/components/ui/action-form'
import { closeWelcome } from '@/lib/spaces/actions'
import type { NamedActor } from '@/lib/types'

import { useSpace } from './use-space'

export interface Greeting {
  name: string
  purpose: string
  contacts: (NamedActor & { role: string })[]
}

export const Welcome = ({ greeting }: { greeting: Promise<Greeting | null> }) => {
  const space = useSpace()
  const shown = use(greeting)
  if (!shown) {
    return null
  }
  const { name, purpose, contacts } = shown
  return (
    <section
      aria-label="Welcome"
      className="mx-3 mt-2 max-h-[45dvh] shrink-0 space-y-3 overflow-y-auto rounded-2xl border border-[#d6defd] bg-[#edf1ff] p-4 wrap-anywhere sm:mx-6 sm:p-5"
    >
      <header className="flex items-start justify-between gap-2">
        <h2 className="text-lg font-semibold tracking-tight">Hi {name}</h2>
        <ActionForm action={closeWelcome.bind(null, { space })}>
          <button type="submit" className="icon-btn" aria-label="Close welcome message" title="Close welcome message">
            <X aria-hidden />
          </button>
        </ActionForm>
      </header>
      <p className="text-secondary-foreground text-[15px] leading-relaxed">{purpose}</p>
      {contacts.length > 0 && (
        <div className="space-y-2 rounded-xl bg-white/70 p-3">
          <h3 className="text-sm font-semibold">Who replies</h3>
          <ul className="grid gap-2 md:grid-cols-[repeat(auto-fit,minmax(200px,1fr))]">
            {contacts.map((contact) => (
              <li key={contact.handle}>
                <PersonLine person={contact} size="sm" detail={contact.role} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
