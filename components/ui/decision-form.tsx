'use client'

import { toast } from '@ui-sdk/react/toast'
import { ArrowRight } from 'lucide-react'
import { useState } from 'react'

import type { Side } from '@/lib/spaces/identity'
import type { Contact } from '@/lib/spaces/membership'
import { sideTitle } from '@/lib/spaces/model'
import { retryDecisionDelivery, sendDecision, withdrawDecision } from '@/lib/tasks/actions'
import { CHOICES, isChoice } from '@/lib/tasks/decision-state'
import type { Choice } from '@/lib/tasks/decision-state'
import type { DecisionSide } from '@/lib/tasks/decisions'
import { MAX_DECISION_TEXT } from '@/lib/tasks/limits'
import { QUESTION_TEXT } from '@/lib/tasks/stops'
import type { DecisionAnswer } from '@/lib/tasks/web'
import { cn } from '@/lib/utils'

import { ActionForm } from './action-form'
import type { ActionDone, FormAction } from './action-form'
import type { Audience } from './audience'
import { body } from './panel'

const announce = ({ notice }: ActionDone) => {
  if (notice !== undefined) {
    toast(notice)
  }
}

export const WithdrawForm = ({ id, epoch, title }: { id: string; epoch: number; title?: string }) => (
  <ActionForm
    action={withdrawDecision.bind(null, { id, epoch })}
    onSuccess={announce}
    className="space-y-2"
    confirm="Il task torna da fare, senza una decisione."
  >
    <button
      type="submit"
      className={cn('button', title !== undefined && 'small')}
      aria-label={title === undefined ? undefined : `Ritira la richiesta di ${title}`}
    >
      Ritira la richiesta
    </button>
  </ActionForm>
)

export const RetryForm = ({ id, decision }: { id: string; decision: string }) => (
  <ActionForm action={retryDecisionDelivery.bind(null, { id, decision })} onSuccess={announce}>
    <button type="submit" className="button">
      Riprova consegna
    </button>
  </ActionForm>
)

export const DecisionForm = ({ answer, audience }: { answer: DecisionAnswer; audience?: Audience }) => {
  const [selected, setSelected] = useState<Choice | null>(null)
  const [later, setLater] = useState(false)
  if (later) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <p>In sospeso</p>
        <button
          type="button"
          className="button"
          onClick={() => {
            setLater(false)
          }}
        >
          Rispondi ora
        </button>
      </div>
    )
  }
  return (
    <ActionForm action={sendDecision.bind(null, answer)} onSuccess={announce} className="space-y-3">
      {(values) => (
        <>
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
            <label className="label">
              {CHOICES[selected].detail}
              <textarea
                aria-describedby={audience?.id}
                className="field"
                rows={2}
                name="detail"
                defaultValue={values.detail}
                required={selected !== 'accept'}
                maxLength={MAX_DECISION_TEXT}
              />
            </label>
          )}
          {selected && (
            <p className="text-muted-foreground text-xs leading-relaxed">
              {selected === 'revise' ? 'Il task resta fermo.' : 'Solo per questo task. Sono esclusi pubblicazioni, spese e nuovi accessi.'}
            </p>
          )}
          <div className="@container flex flex-wrap items-center justify-end gap-3">
            {audience?.line}
            <button
              className="button"
              type="button"
              onClick={() => {
                setLater(true)
              }}
            >
              Più tardi
            </button>
            <button type="submit" className="button primary min-h-10" disabled={!selected}>
              {selected === 'revise' ? 'Invia modifiche' : 'Rispondi e riprendi'} <ArrowRight />
            </button>
          </div>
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

type AskableSide = DecisionSide & { contact: Contact }

const isAskable = (asked: DecisionSide): asked is AskableSide => asked.contact !== null && asked.reads

const Unavailable = ({ side, contact, client }: DecisionSide & { client: string }) => (
  <p className={body}>
    {contact
      ? `Il referente @${contact.handle} non legge questo canale privato. Per chiedergli una decisione, una persona del Team deve aggiungerlo.`
      : `${side === 'team' ? 'Il Team' : sideTitle(side, client)} non ha ancora un referente. Il gestore può nominarlo in Accessi.`}
  </p>
)

interface SideSelectProps {
  sides: DecisionSide[]
  client: string
  value?: string
}

const SideSelect = ({ sides, client, value = '' }: SideSelectProps) => (
  <label className="label">
    Chi decide
    <select key={value} name="side" className="field" required defaultValue={value}>
      <option value="">Scegli il referente</option>
      {sides.map(({ side }) => (
        <option key={side} value={side}>
          {sideTitle(side, client)}
        </option>
      ))}
    </select>
  </label>
)

interface DecisionRequestFormProps {
  action: FormAction
  client: string
  sides: DecisionSide[]
  writer: string
  audience?: Audience
  previous?: Proposal
  onQuestion?: () => void
  onSuccess?: () => void
}

export const DecisionRequestForm = ({
  action,
  client,
  sides,
  writer,
  audience,
  previous,
  onQuestion,
  onSuccess,
}: DecisionRequestFormProps) => {
  const others = sides.filter(({ contact }) => contact?.handle !== writer).toReversed()
  const askable = others.filter(isAskable)
  const unavailable = others.filter((other) => !isAskable(other))
  return (
    <div className="space-y-3">
      {others.length === 0 && <p className={body}>Il referente sei tu: puoi decidere e andare avanti.</p>}
      {unavailable.map((other) => (
        <Unavailable key={other.side} {...other} client={client} />
      ))}
      {unavailable.length > 0 && onQuestion && (
        <button type="button" className="button" onClick={onQuestion}>
          {QUESTION_TEXT.title}
        </button>
      )}
      {askable.length > 0 && (
        <ActionForm
          action={action}
          onSuccess={(done) => {
            announce(done)
            onSuccess?.()
          }}
          className="space-y-3"
        >
          {(values) => (
            <>
              {previous && <p className={body}>Sostituisce la versione {previous.version}.</p>}
              {askable.length > 1 ? (
                <SideSelect sides={askable} client={client} value={values.side ?? previous?.side} />
              ) : (
                <>
                  <input type="hidden" name="side" value={askable[0].side} />
                  <p className={body}>
                    Decide @{askable[0].contact.handle} · {sideTitle(askable[0].side, client)}
                  </p>
                </>
              )}
              <label className="label">
                Domanda
                <textarea
                  defaultValue={values.question ?? previous?.question}
                  name="question"
                  aria-describedby={audience?.id}
                  data-autofocus
                  className="field"
                  required
                  maxLength={MAX_DECISION_TEXT}
                />
              </label>
              <label className="label">
                Che cosa succede se conferma?
                <textarea
                  defaultValue={values.consequence ?? previous?.consequence}
                  name="consequence"
                  aria-describedby={audience?.id}
                  required
                  className="field"
                  maxLength={MAX_DECISION_TEXT}
                />
              </label>
              <div className="@container flex flex-wrap items-center justify-end gap-2">
                {audience?.line}
                <button type="submit" className="button primary">
                  {previous ? 'Invia nuova proposta' : 'Chiedi e sospendi il task'}
                </button>
              </div>
            </>
          )}
        </ActionForm>
      )}
    </div>
  )
}
