'use client'

import { ArrowRight } from 'lucide-react'
import { useState } from 'react'

import { ActionForm } from '@/components/ui/action-form'
import { Button } from '@/components/ui/button'
import { TextArea } from '@/components/ui/text-area'
import { sendDecision } from '@/lib/spaces/actions'
import { CHOICES, isChoice } from '@/lib/spaces/decision-state'
import type { Choice } from '@/lib/spaces/decision-state'
import { MAX_DECISION_TEXT } from '@/lib/spaces/limits'
import { cn } from '@/lib/utils'

export const DecisionForm = ({ space, id, version }: { space: string; id: string; version: number }) => {
  const [selected, setSelected] = useState<Choice | null>(null)
  const [later, setLater] = useState(false)
  if (later) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <p>In sospeso</p>
        <Button
          label="Rispondi ora"
          onClick={() => {
            setLater(false)
          }}
        />
      </div>
    )
  }
  return (
    <ActionForm action={sendDecision.bind(null, { space, decision: id, version })} className="space-y-3">
      <fieldset className="space-y-2">
        <legend className="sr-only">La tua decisione</legend>
        {Object.keys(CHOICES)
          .filter(isChoice)
          .map((value) => (
            <label
              key={value}
              className={cn(
                'flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border bg-white px-3 py-2 text-sm',
                'has-checked:border-primary has-checked:ring-primary has-checked:ring-1'
              )}
            >
              <input
                type="radio"
                name="choice"
                value={value}
                checked={selected === value}
                required
                onChange={() => {
                  setSelected(value)
                }}
                className="accent-primary size-4 shrink-0"
              />
              <strong className="font-medium">{CHOICES[value].option}</strong>
            </label>
          ))}
      </fieldset>
      {selected && (
        <>
          <TextArea
            label={CHOICES[selected].detail}
            rows={2}
            name="detail"
            required={selected !== 'accept'}
            maxLength={MAX_DECISION_TEXT}
          />
          <p className="text-muted-foreground text-xs leading-relaxed">
            {selected === 'revise'
              ? 'L’incarico resta sospeso.'
              : 'Solo per questo incarico. Sono esclusi pubblicazioni, spese e nuovi accessi.'}
          </p>
        </>
      )}
      <div className="flex flex-wrap items-center justify-end gap-3">
        <Button
          label="Più tardi"
          onClick={() => {
            setLater(true)
          }}
        />
        <button type="submit" className="button primary min-h-10" disabled={!selected}>
          {selected === 'revise' ? 'Invia modifiche' : 'Rispondi e riprendi'} <ArrowRight />
        </button>
      </div>
    </ActionForm>
  )
}
