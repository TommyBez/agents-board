import { UserRound } from 'lucide-react'
import { Suspense } from 'react'

import { DEV_PROFILE } from '@/lib/agents'
import { actorLabel, peopleIn } from '@/lib/mentions'

import { actorItem, Choice } from './choice'
import type { ChoiceItem } from './choice'
import { useDirectory } from './workspace-data'

interface AssigneeSelectProps {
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

const Assignees = ({ channel, value, onChange, allowDev = true }: AssigneeSelectProps) => {
  const known = useDirectory()
  const { viewer } = known
  const { people, agents: all } = peopleIn(known, channel)
  const agents = all.filter((a) => a.canWrite !== false && (a.handle !== DEV_PROFILE || allowDev))
  const gone = value !== null && ![...people, ...agents].some((actor) => actor.handle === value)
  return (
    <Choice
      showLabel
      label="Assegna a"
      items={[
        ANYONE,
        ...(gone ? [{ value, label: `@${value} · non disponibile`, disabled: true }] : []),
        ...people.filter(({ handle }) => handle === viewer).map((me) => actorItem(me, `Io (@${viewer})`)),
        ...agents.map((agent) => ({ ...actorItem(agent, actorLabel(agent)), group: 'Agenti' })),
        ...people.filter(({ handle }) => handle !== viewer).map((person) => ({ ...actorItem(person), group: 'Persone' })),
      ]}
      value={value ?? ''}
      onChange={(next) => {
        onChange(next || null)
      }}
    />
  )
}
