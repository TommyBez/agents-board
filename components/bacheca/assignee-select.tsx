'use client'

import {
  Autocomplete,
  AutocompleteContent,
  AutocompleteInput,
  AutocompleteItem,
  AutocompleteLabel,
  AutocompleteList,
} from '@ui-sdk/react/autocomplete'
import { AuthorAvatar } from './author'
import { Choice, type ChoiceItem } from './choice'
import { DueDate } from './due-date'
import { DEV_PROFILE } from '@/lib/agents'
import { actorLabel } from '@/lib/mentions'
import { MAX_NEEDS, MAX_PROJECT, PRIORITIES, PRIORITY_NAMES, type TaskFields } from '@/lib/tasks/fields'
import type { ChatTask } from '@/lib/types'
import { Flag, UserRound, X } from 'lucide-react'
import { useWorkspace } from './navigation'
import { usePeople } from './workspace-data'
import { snippet } from './format'

interface AssigneeSelectProps {
  channel: string
  value: string | null
  onChange: (value: string | null) => void
  disabled?: boolean
  allowDev?: boolean
  label?: string
}

export function AssigneeSelect({ channel, value, onChange, disabled, allowDev = true, label = 'Assegna a' }: AssigneeSelectProps) {
  const { viewer } = useWorkspace()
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
      icon: <AuthorAvatar size="xs" handle={agent.handle} kind={agent.kind === 'agent' ? 'agent' : 'external-agent'} />,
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
      label={label}
      items={items}
      value={value ?? ''}
      disabled={disabled || isLoading}
      onChange={(next) => onChange(next || null)}
      searchable={items.length > 6}
    />
  )
}

export function FieldInputs({
  fields,
  onChange,
  tasks,
}: {
  fields: TaskFields
  onChange: (fields: Partial<TaskFields>) => void
  tasks: ChatTask[]
}) {
  const projects = [...new Set(tasks.map((task) => task.project).filter(Boolean))]
  return (
    <>
      <Autocomplete value={fields.project} onValueChange={(project) => onChange({ project })} openOnFocus>
        <div className="label">
          <AutocompleteLabel>Progetto</AutocompleteLabel>
          <AutocompleteInput className="field h-10 px-3" placeholder="Nessuno" maxLength={MAX_PROJECT} />
        </div>
        {projects.length > 0 && (
          <AutocompleteContent sideOffset={6} collisionPadding={10} className="surface choice-popup">
            <AutocompleteList className="overflow-y-auto">
              {projects.map((name) => (
                <AutocompleteItem className="choice-row" key={name} value={name}>
                  {name}
                </AutocompleteItem>
              ))}
            </AutocompleteList>
          </AutocompleteContent>
        )}
      </Autocomplete>
      <Choice
        label="Priorità"
        showLabel
        value={fields.priority}
        onChange={(priority) => onChange({ priority: priority as TaskFields['priority'] })}
        items={PRIORITIES.map((value) => ({
          value,
          label: PRIORITY_NAMES[value],
          icon: (
            <Flag
              size={14}
              className="shrink-0"
              fill="currentColor"
              style={{ color: { urgent: '#c63845', high: '#c27412', normal: '#69738b', low: '#7c93c2' }[value] }}
            />
          ),
        }))}
      />
      <DueDate value={fields.due} onChange={(due) => onChange({ due })} />
    </>
  )
}

export function NeedsInput({
  choices,
  value,
  onChange,
}: {
  choices: { id: string; text: string }[]
  value: string[]
  onChange: (value: string[]) => void
}) {
  if (!choices.length && !value.length) return null
  const rest = choices.filter((item) => !value.includes(item.id))
  return (
    <div className="space-y-2">
      <Choice
        label="Dipendenze"
        showLabel
        value=""
        disabled={!rest.length || value.length >= MAX_NEEDS}
        onChange={(next) => onChange([...value, next])}
        placeholder={value.length ? 'Aggiungi dipendenza' : 'Nessuna'}
        items={rest.map(({ id, text }) => ({ value: id, label: snippet(text).slice(0, 100) }))}
      />
      {value.map((id) => {
        const name = snippet(choices.find((item) => item.id === id)?.text ?? id)
        return (
          <div key={id} className="flex items-center gap-2 rounded-md bg-muted pr-1 pl-2.5 text-[13px]">
            <span className="shrink-0 text-muted-foreground">Dopo</span>
            <span className="min-w-0 flex-1 truncate">{name}</span>
            <button
              type="button"
              className="icon-btn size-7"
              aria-label={`Rimuovi dipendenza ${name}`}
              onClick={() => onChange(value.filter((key) => key !== id))}
            >
              <X />
            </button>
          </div>
        )
      })}
    </div>
  )
}
