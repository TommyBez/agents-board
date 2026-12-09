'use client'

import { AGENTS } from '@/lib/agents'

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
  const showExtra = extraHandle && extraHandle !== viewer && !(extraHandle in AGENTS)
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
        {showExtra && <option value={extraHandle}>@{extraHandle}</option>}
        <optgroup label="Agenti">
          {Object.values(AGENTS).map((agent) => (
            <option key={agent.handle} value={agent.handle}>
              @{agent.handle} · {agent.role}
            </option>
          ))}
        </optgroup>
      </select>
    </>
  )
}
