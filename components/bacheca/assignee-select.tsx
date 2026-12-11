'use client'

import { use } from 'react'
import { actorLabel } from '@/lib/mentions'
import { WorkspaceDirectory } from './workspace-data'

interface AssigneeSelectProps {
  id: string
  label: string
  viewer: string
  value: string | null
  onChange: (value: string | null) => void
  disabled?: boolean
}

export function AssigneeSelect({ id, label, viewer, value, onChange, disabled }: AssigneeSelectProps) {
  const actors = use(WorkspaceDirectory)?.actors ?? []
  const agents = actors.filter((actor) => actor.kind === 'agent')
  // An existing assignment from MCP may not be offered for new assignments in the app.
  const extra = value && value !== viewer && !agents.some((agent) => agent.handle === value)
    ? (actors.find((actor) => actor.handle === value) ?? { handle: value })
    : null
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
