import { UserRound } from 'lucide-react'
import { Suspense, use } from 'react'

import { Avatar } from '@/components/ui/avatar'
import { DEV_PROFILE } from '@/lib/agents'
import { actorLabel, peopleIn } from '@/lib/mentions'
import type { Directory } from '@/lib/types'

import { Choice } from './choice'
import type { ChoiceItem } from './choice'

interface AssigneeSelectProps {
  directory: Promise<Directory>
  channel: string
  value: string | null
  onChange: (value: string | null) => void
  allowDev?: boolean
}

const ANYONE: ChoiceItem = { value: '', label: 'Chiunque', icon: <UserRound size={15} className="text-muted-foreground shrink-0" /> }

export const AssigneeSelect = (props: AssigneeSelectProps) => (
  <Suspense fallback={<Choice showLabel label="Assegna a" items={[ANYONE]} value="" disabled onChange={props.onChange} />}>
    <Assignees {...props} />
  </Suspense>
)

const Assignees = ({ directory, channel, value, onChange, allowDev = true }: AssigneeSelectProps) => {
  const known = use(directory)
  const { viewer } = known
  const { people, agents: all } = peopleIn(known, channel)
  const agents = all.filter((a) => a.canWrite !== false && (a.handle !== DEV_PROFILE || allowDev))
  const extra = value !== null && ![...people, ...agents].some((actor) => actor.handle === value)
  const items = [ANYONE]
  if (extra) {
    items.push({ value, label: `@${value} · non disponibile`, disabled: true })
  }
  const me = people.find((person) => person.handle === viewer)
  if (me) {
    items.push({ value: viewer, label: `Io (@${viewer})`, icon: <Avatar {...me} size="xs" /> })
  }
  for (const agent of agents) {
    items.push({
      value: agent.handle,
      label: actorLabel(agent),
      group: 'Agenti',
      icon: <Avatar {...agent} size="xs" />,
    })
  }
  for (const person of people) {
    if (person.handle === viewer) {
      continue
    }
    items.push({
      value: person.handle,
      label: `${person.name} (@${person.handle})`,
      group: 'Persone',
      icon: <Avatar {...person} size="xs" />,
    })
  }
  return (
    <Choice
      showLabel
      label="Assegna a"
      items={items}
      value={value ?? ''}
      onChange={(next) => {
        onChange(next || null)
      }}
    />
  )
}
