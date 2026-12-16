'use client'

import { useState } from 'react'
import { ArrowRight } from 'lucide-react'
import type { Choice } from '@/lib/spaces/decisions'
import { SpaceForm } from './controls'

const options = [
  ['accept', 'Confermo la proposta'],
  ['limit', 'Procedi con limiti'],
  ['revise', 'Chiedi modifiche'],
] as const

export function DecisionForm({ path, id, version }: { path: string; id: string; version: number }) {
  const [selected, select] = useState<Choice | null>(null)
  const [later, defer] = useState(false)
  if (later)
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <p>In sospeso</p>
        <button className="button" onClick={() => defer(false)}>
          Rispondi ora
        </button>
      </div>
    )
  return (
    <SpaceForm intent="decide" path={path} values={{ id, version }} className="space-y-3">
      <fieldset className="space-y-2">
        <legend className="sr-only">La tua decisione</legend>
        {options.map(([value, label]) => (
          <label
            key={value}
            className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border bg-white px-3 py-2 text-sm has-checked:border-primary has-checked:ring-1 has-checked:ring-primary"
          >
            <input
              type="radio"
              name="choice"
              value={value}
              checked={selected === value}
              required
              onChange={() => select(value)}
              className="size-4 shrink-0 accent-primary"
            />
            <strong className="font-medium">{label}</strong>
          </label>
        ))}
      </fieldset>
      {selected && (
        <label className="label">
          {selected === 'limit' ? 'Quali limiti?' : selected === 'revise' ? 'Cosa va cambiato?' : 'Nota (facoltativa)'}
          <textarea className="field" rows={2} name="detail" required={selected !== 'accept'} maxLength={500} />
        </label>
      )}
      {selected && (
        <p className="text-xs leading-relaxed text-muted-foreground">
          {selected === 'revise' ? 'L’incarico resta sospeso.' : 'Solo per questo incarico. Sono esclusi pubblicazioni, spese e nuovi accessi.'}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-end gap-3">
        <button className="button" type="button" onClick={() => defer(true)}>
          Più tardi
        </button>
        <button className="button primary min-h-10" disabled={!selected}>
          {selected === 'revise' ? 'Invia modifiche' : 'Rispondi e riprendi'} <ArrowRight />
        </button>
      </div>
    </SpaceForm>
  )
}
