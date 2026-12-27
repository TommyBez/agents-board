'use client'

import { CheckCircle2 } from 'lucide-react'
import { useRef } from 'react'

import { ActionForm } from '@/components/ui/action-form'
import type { FormAction } from '@/components/ui/action-form'
import { body } from '@/components/ui/panel'
import { formValues, keepValues } from '@/lib/action-result'
import { MAX_TASK_RESULT } from '@/lib/board/limits'
import type { Participant } from '@/lib/spaces/model'
import { assignTask, taskWork } from '@/lib/tasks/actions'
import { MAX_EXPECTED_LABEL } from '@/lib/tasks/expected-result'
import { ANSWER_TEXT, QUESTION_TEXT } from '@/lib/tasks/stops'
import { cn } from '@/lib/utils'

import { RecipientSelect } from './recipient-select'

interface Receivers {
  people: Participant[]
  client: string
}

const Receiver = ({ people, client, value = '' }: Receivers & { value?: string }) => (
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

export const PromotionForm = ({ action, people, client }: Receivers & { action: FormAction }) => (
  <ActionForm action={action} className="mt-3 space-y-3">
    {(values) => (
      <>
        <Receiver people={people} client={client} value={values.to} />
        <label className="label">
          Risultato atteso
          <textarea name="expected" className="field" maxLength={MAX_EXPECTED_LABEL} required defaultValue={values.expected} />
        </label>
        <button type="submit" className="button primary">
          Affida nello stesso thread
        </button>
      </>
    )}
  </ActionForm>
)

export const DeliveryForm = ({ action }: { action: FormAction }) => (
  <ActionForm action={action} className="bg-sidebar space-y-3 rounded-xl p-4">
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
        <button type="submit" className="button primary">
          Consegna e chiudi <CheckCircle2 />
        </button>
      </>
    )}
  </ActionForm>
)

interface ReasonFormProps {
  action: FormAction
  submit: string
  label?: string
  hint?: string
  tone?: 'danger' | 'primary'
  receivers?: Receivers
}

export const ReasonForm = ({ action, submit, label = 'Motivo', hint, tone, receivers }: ReasonFormProps) => (
  <ActionForm action={action} className="mt-3 space-y-3">
    {(values) => (
      <>
        {receivers && <Receiver {...receivers} value={values.to} />}
        <label className="label">
          {label}
          <textarea name="note" required maxLength={MAX_TASK_RESULT} className="field" defaultValue={values.note} />
          {hint !== undefined && <span className={body}>{hint}</span>}
        </label>
        <button type="submit" className={cn('button', tone)}>
          {submit}
        </button>
      </>
    )}
  </ActionForm>
)

export const ReassignForm = ({ id, assignee, ...receivers }: Receivers & { id: string; assignee: string | null }) => {
  const reassign = async (form: FormData) => await assignTask({ id, assignee: formValues(form).to ?? null, expected: assignee })
  return (
    <ActionForm action={async (form) => await keepValues(form, reassign(form))} className="mt-3 space-y-3">
      {(values) => (
        <>
          <Receiver {...receivers} value={values.to} />
          <button type="submit" className="button small">
            Riassegna
          </button>
        </>
      )}
    </ActionForm>
  )
}

interface TaskTarget {
  id: string
  epoch: number
}

const noteOf = (form: FormData): string => formValues(form).note ?? ''

export const QuestionForm = ({ id, epoch }: TaskTarget) => (
  <ReasonForm
    action={async (form) => await keepValues(form, taskWork({ id, epoch, action: 'question', text: noteOf(form) }))}
    label={QUESTION_TEXT.label}
    hint={QUESTION_TEXT.hint}
    submit={QUESTION_TEXT.title}
  />
)

export const AnswerForm = ({ id, epoch, question }: TaskTarget & { question: string }) => {
  const sent = useRef<{ text: string; clientId: string } | null>(null)
  const answer = async (form: FormData) => {
    const text = noteOf(form)
    if (sent.current?.text !== text) {
      sent.current = { text, clientId: crypto.randomUUID() }
    }
    const { clientId } = sent.current
    return await keepValues(form, taskWork({ id, epoch, action: 'answer', text, question, clientId }))
  }
  return <ReasonForm action={answer} label={ANSWER_TEXT.label} submit={ANSWER_TEXT.title} tone="primary" />
}
