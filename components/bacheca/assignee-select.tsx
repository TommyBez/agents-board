'use client'

import { UserRound } from 'lucide-react'
import { DEV_PROFILE } from '@/lib/agents'
import { actorLabel } from '@/lib/mentions'
import { AuthorAvatar } from './author'
import { Choice, type ChoiceItem } from './choice'
import { useEnvironment } from './environment'
import { usePeople } from './workspace-data'

interface AssigneeSelectProps {
  channel: string
  value: string | null
  onChange: (value: string | null) => void
  disabled?: boolean
  allowDev?: boolean
}

export function AssigneeSelect({ channel, value, onChange, disabled, allowDev = true }: AssigneeSelectProps) {
  const { viewer } = useEnvironment()
  const { data, isLoading } = usePeople(channel)
  const people = data?.people ?? []
  const agents = data?.agents.filter((a) => a.canWrite !== false && (a.handle !== DEV_PROFILE || allowDev)) ?? []
  const extra = value && ![...people, ...agents].some((actor) => actor.handle === value)
  const items: ChoiceItem[] = [
    { value: '', label: isLoading ? 'Caricamento…' : 'Chiunque', icon: <UserRound size={15} className="shrink-0 text-muted-foreground" /> },
  ]
  if (extra) items.push({ value, label: `@${value}${!isLoading ? ' · non disponibile' : ''}`, disabled: true })
  if (people.some((person) => person.handle === viewer)) {
    items.push({ value: viewer, label: `Io (@${viewer})`, icon: <AuthorAvatar size="xs" handle={viewer} kind="human" /> })
  }
  for (const agent of agents) {
    items.push({
      value: agent.handle,
      label: actorLabel(agent),
      group: 'Agenti',
      icon: <AuthorAvatar size="xs" handle={agent.handle} kind={agent.kind} />,
    })
  }
  for (const person of people) {
    if (person.handle === viewer) continue
    items.push({
      value: person.handle,
      label: `${person.name} (@${person.handle})`,
      group: 'Persone',
      icon: <AuthorAvatar size="xs" handle={person.handle} kind="human" />,
    })
  }
  return (
    <Choice
      showLabel
      label="Assegna a"
      items={items}
      value={value ?? ''}
      disabled={disabled || isLoading}
      onChange={(next) => onChange(next || null)}
    />
  )
}
