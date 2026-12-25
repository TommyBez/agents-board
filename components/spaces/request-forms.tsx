'use client'

import { CheckCircle2 } from 'lucide-react'

import { ActionForm } from '@/components/ui/action-form'
import type { FormAction } from '@/components/ui/action-form'
import { Button } from '@/components/ui/button'
import { TextArea } from '@/components/ui/text-area'
import { MAX_TASK_RESULT } from '@/lib/board/limits'
import { MAX_EXPECTED_LABEL } from '@/lib/spaces/expected-result'
import { SIDES } from '@/lib/spaces/identity'
import type { Side } from '@/lib/spaces/identity'
import { MAX_DECISION_TEXT } from '@/lib/spaces/limits'
import { sideTitle } from '@/lib/spaces/model'
import type { Participant } from '@/lib/spaces/model'

import { body } from './layouts'
import { RecipientSelect } from './recipient-select'

interface Receivers {
  people: Participant[]
  client: string
}

const Receiver = ({ people, client }: Receivers) => (
  <RecipientSelect label="Affida a" empty="Scegli il responsabile" people={people} client={client} name="to" required defaultValue="" />
)

export const PromotionForm = ({ action, people, client }: Receivers & { action: FormAction }) => (
  <ActionForm action={action} className="mt-3 space-y-3">
    <Receiver people={people} client={client} />
    <TextArea label="Risultato atteso" name="expected" maxLength={MAX_EXPECTED_LABEL} required />
    <Button label="Affida nello stesso thread" type="submit" className="primary" />
  </ActionForm>
)

export const DeliveryForm = ({ action }: { action: FormAction }) => (
  <ActionForm action={action} className="bg-sidebar space-y-3 rounded-xl p-4">
    <TextArea label="Risultato finale" name="note" required rows={3} maxLength={MAX_TASK_RESULT} placeholder="Sintesi della consegna" />
    <button type="submit" className="button primary">
      Consegna e chiudi <CheckCircle2 />
    </button>
  </ActionForm>
)

interface Proposal {
  version: number
  side: Side
  question: string
  consequence: string
}

export const DecisionRequestForm = ({ action, client, previous }: { action: FormAction; client: string; previous?: Proposal }) => (
  <ActionForm action={action} className="mt-3 space-y-3">
    {previous && <p className={body}>Sostituisce la versione {previous.version}.</p>}
    <label className="label">
      A chi spetta la scelta?
      <select name="side" className="field" required defaultValue={previous?.side ?? ''}>
        <option value="">Scegli il referente</option>
        {SIDES.toReversed().map((side) => (
          <option key={side} value={side}>
            {sideTitle(side, client)}
          </option>
        ))}
      </select>
    </label>
    <TextArea label="Domanda" defaultValue={previous?.question} name="question" required maxLength={MAX_DECISION_TEXT} />
    <TextArea
      label="Cosa succede se accetta?"
      defaultValue={previous?.consequence}
      name="consequence"
      required
      maxLength={MAX_DECISION_TEXT}
    />
    <Button label={previous ? 'Invia nuova proposta' : 'Sospendi e chiedi'} type="submit" className="primary" />
  </ActionForm>
)

interface ReasonFormProps {
  action: FormAction
  submit: string
  danger?: boolean
  receivers?: Receivers
}

export const ReasonForm = ({ action, submit, danger = false, receivers }: ReasonFormProps) => (
  <ActionForm action={action} className="mt-3 space-y-3">
    {receivers && <Receiver {...receivers} />}
    <TextArea label="Motivo" name="note" required maxLength={MAX_TASK_RESULT} />
    <Button label={submit} type="submit" className={danger ? 'danger' : undefined} />
  </ActionForm>
)
