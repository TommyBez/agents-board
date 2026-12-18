'use client'

import { CheckCircle2 } from 'lucide-react'
import { ActionForm, type FormAction } from '@/components/ui/action-form'
import { MAX_TASK_RESULT } from '@/lib/board/limits'
import { MAX_EXPECTED_LABEL } from '@/lib/spaces/expected-result'
import { SIDES, type Side } from '@/lib/spaces/identity'
import { MAX_DECISION_TEXT } from '@/lib/spaces/limits'
import { sideTitle, type Participant } from '@/lib/spaces/model'
import { body } from './panel'
import { RecipientSelect } from './recipient-select'

interface Receivers {
  people: Participant[]
  client: string
}

function Receiver({ people, client, value = '' }: Receivers & { value?: string }) {
  return (
    <RecipientSelect
      key={value}
      label="Affida a"
      empty="Scegli il responsabile"
      people={people}
      client={client}
      name="to"
      required
      defaultValue={value}
    />
  )
}

export function PromotionForm({ action, people, client }: Receivers & { action: FormAction }) {
  return (
    <ActionForm action={action} className="mt-3 space-y-3">
      {(values) => (
        <>
          <Receiver people={people} client={client} value={values.to} />
          <label className="label">
            Risultato atteso
            <textarea name="expected" className="field" maxLength={MAX_EXPECTED_LABEL} required defaultValue={values.expected} />
          </label>
          <button className="button primary">Affida nello stesso thread</button>
        </>
      )}
    </ActionForm>
  )
}

export function DeliveryForm({ action }: { action: FormAction }) {
  return (
    <ActionForm action={action} className="space-y-3 rounded-xl bg-sidebar p-4">
      {(values) => (
        <>
          <label className="label">
            Risultato finale
            <textarea
              name="note"
              className="field"
              required
              rows={3}
              maxLength={MAX_TASK_RESULT}
              placeholder="Sintesi della consegna"
              defaultValue={values.note}
            />
          </label>
          <button className="button primary">
            Consegna e chiudi <CheckCircle2 />
          </button>
        </>
      )}
    </ActionForm>
  )
}

interface Proposal {
  version: number
  side: Side
  question: string
  consequence: string
}

export function DecisionRequestForm({ action, client, previous }: { action: FormAction; client: string; previous?: Proposal }) {
  return (
    <ActionForm action={action} className="mt-3 space-y-3">
      {(values) => (
        <>
          {previous && <p className={body}>Sostituisce la versione {previous.version}.</p>}
          <label className="label">
            A chi spetta la scelta?
            <select key={values.side} name="side" className="field" required defaultValue={values.side ?? previous?.side ?? ''}>
              <option value="">Scegli il referente</option>
              {SIDES.toReversed().map((side) => (
                <option key={side} value={side}>
                  {sideTitle(side, client)}
                </option>
              ))}
            </select>
          </label>
          <label className="label">
            Domanda
            <textarea
              defaultValue={values.question ?? previous?.question}
              name="question"
              className="field"
              required
              maxLength={MAX_DECISION_TEXT}
            />
          </label>
          <label className="label">
            Cosa succede se accetta?
            <textarea
              defaultValue={values.consequence ?? previous?.consequence}
              name="consequence"
              required
              className="field"
              maxLength={MAX_DECISION_TEXT}
            />
          </label>
          <button className="button primary">{previous ? 'Invia nuova proposta' : 'Sospendi e chiedi'}</button>
        </>
      )}
    </ActionForm>
  )
}

interface ReasonFormProps {
  action: FormAction
  submit: string
  danger?: boolean
  receivers?: Receivers
}

export function ReasonForm({ action, submit, danger, receivers }: ReasonFormProps) {
  return (
    <ActionForm action={action} className="mt-3 space-y-3">
      {(values) => (
        <>
          {receivers && <Receiver {...receivers} value={values.to} />}
          <label className="label">
            Motivo
            <textarea name="note" required maxLength={MAX_TASK_RESULT} className="field" defaultValue={values.note} />
          </label>
          <button className={danger ? 'button danger' : 'button'}>{submit}</button>
        </>
      )}
    </ActionForm>
  )
}
