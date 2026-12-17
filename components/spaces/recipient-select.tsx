import type { ComponentProps } from 'react'
import { viaPerson } from '@/lib/mentions'
import { sideTitle, type Participant } from '@/lib/spaces/model'
import { cn } from '@/lib/utils'

export function recipientLabel({ name, side, via }: Participant, client: string): string {
  return [name, sideTitle(side, client), via && viaPerson(via)].filter(Boolean).join(' · ')
}

interface RecipientSelectProps extends ComponentProps<'select'> {
  label: string
  empty: string
  people: Participant[]
  client: string
  hint?: string
}

export function RecipientSelect({ label, empty, people, client, hint, className, ...select }: RecipientSelectProps) {
  return (
    <label className="label">
      {label}
      <select className={cn('field min-h-11', className)} {...select}>
        <option value="">{empty}</option>
        {people.map((person) => (
          <option key={person.handle} value={person.handle}>
            {recipientLabel(person, client)}
          </option>
        ))}
      </select>
      {hint && <span className="font-normal text-muted-foreground">{hint}</span>}
    </label>
  )
}
