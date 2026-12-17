'use client'

import { UserRound } from 'lucide-react'
import { Avatar } from '@/components/ui/avatar'
import { DEV_PROFILE } from '@/lib/agents'
import { actorLabel } from '@/lib/mentions'
import { Choice, type ChoiceItem } from './choice'
import { useEnvironment } from './environment'
import { usePeople } from './workspace-data'

interface AssigneeSelectProps {
  channel: string
  value: string | null
  onChange: (value: string | null) => void
  allowDev?: boolean
}

export function AssigneeSelect({ channel, value, onChange, allowDev = true }: AssigneeSelectProps) {
  const { viewer } = useEnvironment()
  const { data, isLoading } = usePeople(channel)
  const people = data?.people ?? []
  const agents = data?.agents.filter((a) => a.canWrite !== false && (a.handle !== DEV_PROFILE || allowDev)) ?? []
  const extra = value && ![...people, ...agents].some((actor) => actor.handle === value)
  const items: ChoiceItem[] = [
    { value: '', label: 'Chiunque', icon: <UserRound size={15} className="shrink-0 text-muted-foreground" /> },
  ]
  if (extra) items.push({ value, label: `@${value}${!isLoading ? ' · non disponibile' : ''}`, disabled: true })
  const me = people.find((person) => person.handle === viewer)
  if (me) items.push({ value: viewer, label: `Io (@${viewer})`, icon: <Avatar {...me} size="xs" /> })
  for (const agent of agents) {
    items.push({
      value: agent.handle,
      label: actorLabel(agent),
      group: 'Agenti',
      icon: <Avatar {...agent} size="xs" />,
    })
  }
  for (const person of people) {
    if (person.handle === viewer) continue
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
      disabled={isLoading}
      onChange={(next) => onChange(next || null)}
    />
  )
}
