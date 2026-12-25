import type { ComponentProps } from 'react'

import { viaPerson } from '@/lib/mentions'
import { sideTitle } from '@/lib/spaces/model'
import type { Participant } from '@/lib/spaces/model'

export const recipientLabel = ({ name, side, via }: Participant, client: string): string =>
  [name, sideTitle(side, client), via === undefined ? '' : viaPerson(via)].filter(Boolean).join(' · ')

interface RecipientSelectProps extends ComponentProps<'select'> {
  label: string
  empty: string
  people: Participant[]
  client: string
  hint?: string
}

export const RecipientSelect = ({ label, empty, people, client, hint = '', ...select }: RecipientSelectProps) => (
  <label className="label">
    {label}
    <select className="field min-h-11" {...select}>
      <option value="">{empty}</option>
      {people.map((person) => (
        <option key={person.handle} value={person.handle}>
          {recipientLabel(person, client)}
        </option>
      ))}
    </select>
    {hint !== '' && <span className="text-muted-foreground font-normal">{hint}</span>}
  </label>
)
