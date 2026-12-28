'use client'

import { useState } from 'react'

import { Choice } from '@/components/t-board/choice'
import { ActionForm } from '@/components/ui/action-form'
import type { AgentLevel } from '@/lib/agents'
import { setAgentLevel } from '@/lib/spaces/actions'

const LABELS: Record<AgentLevel, string> = {
  disabled: 'Disabilitato',
  administrator: 'Solo amministratore',
  team: 'Team',
  everyone: 'Team e Cliente',
}

interface AgentLevelProps {
  space: string
  handle: string
  name: string
  levels: AgentLevel[]
  current: AgentLevel
}

export const AgentLevelForm = ({ space, handle, name, levels, current }: AgentLevelProps) => {
  const [selected, setSelected] = useState(current)
  const reduced = levels.indexOf(selected) < levels.indexOf(current)
  return (
    <ActionForm key={selected} action={setAgentLevel.bind(null, { space, agent: handle })} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="level" value={selected} />
      <Choice
        label={`Chi può dare lavoro a ${name}`}
        value={selected}
        onChange={setSelected}
        items={levels.map((value) => ({ value, label: LABELS[value] }))}
      />
      {selected !== current && (
        <button className="button primary" type="submit">
          Salva
        </button>
      )}
      {reduced && (
        <output className="basis-full text-sm text-amber-800">
          I task di chi perde il permesso si fermeranno e torneranno senza responsabile.
        </output>
      )}
    </ActionForm>
  )
}
