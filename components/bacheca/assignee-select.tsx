'use client'

import useSWR from 'swr'
import { actorLabel } from '@/lib/mentions'
import type { WorkspaceActor } from '@/lib/types'

interface AssigneeSelectProps {
  id: string
  label: string
  viewer: string
  value: string | null
  onChange: (value: string | null) => void
  disabled?: boolean
  extraHandle?: string | null
}

export function AssigneeSelect({ id, label, viewer, value, onChange, disabled, extraHandle }: AssigneeSelectProps) {
  // The server only lists the built-in agents this viewer may assign.
  const { data: workspace } = useSWR<{ actors: WorkspaceActor[] }>('/api/workspace')
  const actors = workspace?.actors ?? []
  const agents = actors.filter((actor) => actor.kind === 'agent')
  const showExtra = extraHandle && extraHandle !== viewer && !agents.some((agent) => agent.handle === extraHandle)
  // The current assignee, named as task cards name it: an external agent as "<name> via @<person>".
  const extra = showExtra ? (actors.find((actor) => actor.handle === extraHandle) ?? { handle: extraHandle }) : null
  return (
    <>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <select
        id={id}
        value={value ?? ''}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value || null)}
        className="h-8 rounded-md border border-input bg-background px-2 font-mono text-xs focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50"
      >
        <option value="">Nessuno</option>
        <option value={viewer}>@{viewer} (io)</option>
        {extra && <option value={extra.handle}>{actorLabel(extra)}</option>}
        {agents.length > 0 && (
          <optgroup label="Agenti">
            {agents.map((agent) => (
              <option key={agent.handle} value={agent.handle}>
                @{agent.handle}
                {agent.role ? ` · ${agent.role}` : ''}
              </option>
            ))}
          </optgroup>
        )}
      </select>
    </>
  )
}
