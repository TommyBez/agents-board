import { ArrowRight, CheckCircle2, CircleHelp, Hand, Timer } from 'lucide-react'
import type { ReactNode } from 'react'

import { ActionButton, ActionForm } from '@/components/ui/action-form'
import type { FormAction } from '@/components/ui/action-form'
import { Button } from '@/components/ui/button'
import { TextArea } from '@/components/ui/text-area'
import { MAX_TASK_RESULT } from '@/lib/board/limits'
import { formatDate } from '@/lib/dates'
import { nameVia } from '@/lib/mentions'
import { askDecision, reassignRequest, settleRequest, turnIntoRequest, workOnRequest } from '@/lib/spaces/actions'
import type { Decision } from '@/lib/spaces/decisions'
import { MAX_EXPECTED_LABEL } from '@/lib/spaces/expected-result'
import { SIDES } from '@/lib/spaces/identity'
import { MAX_DECISION_TEXT } from '@/lib/spaces/limits'
import { sideTitle } from '@/lib/spaces/model'
import type { Participant, SpaceIntro } from '@/lib/spaces/model'
import type { SharedThread } from '@/lib/spaces/thread'

import { body, link } from './layouts'
import { RecipientSelect } from './recipient-select'
import { State } from './rows'

interface RequestPanelProps {
  space: SpaceIntro
  thread: SharedThread
  people: Participant[]
}

const Receiver = ({ people, client }: { people: Participant[]; client: string }) => (
  <RecipientSelect
    label="Affida a"
    empty="Scegli il responsabile"
    people={people.filter((person) => person.canWrite)}
    client={client}
    name="to"
    required
    defaultValue=""
  />
)

const Promotion = ({ space, thread: { root }, people }: RequestPanelProps) => (
  <details className="mt-4 border-t pt-3">
    <summary className={link}>
      Trasforma in incarico <ArrowRight size={15} />
    </summary>
    <ActionForm
      action={turnIntoRequest.bind(null, { space: space.path, message: root.id, revision: root.revision })}
      className="mt-3 space-y-3"
    >
      <Receiver people={people} client={space.name} />
      <TextArea label="Risultato atteso" name="expected" maxLength={MAX_EXPECTED_LABEL} required />
      <Button label="Affida nello stesso thread" type="submit" className="primary" />
    </ActionForm>
  </details>
)

interface AssignmentProps {
  task: NonNullable<SharedThread['task']>
  progress: SharedThread['progress']
  owner?: Participant
}

const Assignment = ({ task, progress, owner }: AssignmentProps) => (
  <>
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <State {...progress} />
      {task.assignee !== null && <span className="font-medium">{owner ? nameVia(owner) : `@${task.assignee}`}</span>}
      {task.project && <span className={body}>· {task.project}</span>}
      {task.due && <span className={body}>Entro il {formatDate(new Date(task.due), 'day')}</span>}
    </div>
    {task.claimUntil !== null && (
      <p className={`flex items-start gap-2 ${body}`}>
        <Timer size={16} aria-hidden className="mt-1 shrink-0" />
        Presa in carico fino al {formatDate(new Date(task.claimUntil))}
      </p>
    )}
    {task.state === 'ready' && !owner && (
      <p className="text-destructive text-sm">Il destinatario non è più attivo. Serve un nuovo responsabile.</p>
    )}
  </>
)

interface DecisionRequestProps {
  action: FormAction
  client: string
  previous?: Decision
}

const DecisionRequest = ({ action, client, previous }: DecisionRequestProps) => (
  <details>
    <summary className={link}>
      <CircleHelp size={15} />
      {previous ? 'Riformula la proposta' : 'Chiedi una decisione'}
    </summary>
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
  </details>
)

interface OperationProps {
  label: string
  action: FormAction
  danger?: boolean
  children?: ReactNode
}

const Operation = ({ label, action, danger = false, children }: OperationProps) => (
  <details>
    <summary className="text-muted-foreground cursor-pointer text-sm font-medium">{label}</summary>
    <ActionForm action={action} className="mt-3 space-y-3">
      {children}
      <TextArea label="Motivo" name="note" required maxLength={MAX_TASK_RESULT} />
      <Button label={label} type="submit" className={danger ? 'danger' : undefined} />
    </ActionForm>
  </details>
)

export const RequestPanel = ({ space, thread, people }: RequestPanelProps) => {
  const { task, progress, can, history } = thread
  if (!task) {
    return thread.promote && <Promotion space={space} thread={thread} people={people} />
  }
  const owner = people.find((person) => person.handle === (task.claimedBy ?? task.assignee))
  const target = { space: space.path, task: task.id, epoch: task.epoch }
  const previous = task.state === 'blocked' ? history[0] : undefined
  return (
    <div className="mt-5 space-y-4 border-t pt-4">
      <Assignment task={task} progress={progress} owner={owner} />
      {task.result !== null && (
        <div className="rounded-xl bg-emerald-50 p-4 text-emerald-950">
          <h2 className="mb-2 flex items-center gap-2 font-semibold">
            <CheckCircle2 size={17} />
            Risultato consegnato
          </h2>
          <p className="text-[15px] leading-relaxed whitespace-pre-line">{task.result}</p>
        </div>
      )}
      {task.reason !== null && <p className="bg-sidebar rounded-lg p-3 text-sm whitespace-pre-line">{task.reason}</p>}
      <div className="flex flex-wrap gap-2 empty:hidden">
        {can.claim && (
          <ActionForm action={workOnRequest.bind(null, { ...target, step: 'take' })}>
            <Button icon={Hand} label="Prendi in carico" type="submit" className="primary" />
          </ActionForm>
        )}
        {can.held && (
          <>
            <ActionButton action={workOnRequest.bind(null, { ...target, step: 'renew' })} label="Rinnova" />
            <ActionButton action={workOnRequest.bind(null, { ...target, step: 'release' })} label="Rimetti in coda" />
          </>
        )}
        {can.reopen && <ActionButton action={workOnRequest.bind(null, { ...target, step: 'retry' })} label="Riprova" />}
      </div>
      {can.held && (
        <ActionForm action={settleRequest.bind(null, { ...target, outcome: 'deliver' })} className="bg-sidebar space-y-3 rounded-xl p-4">
          <TextArea
            label="Risultato finale"
            name="note"
            required
            rows={3}
            maxLength={MAX_TASK_RESULT}
            placeholder="Sintesi della consegna"
          />
          <button type="submit" className="button primary">
            Consegna e chiudi <CheckCircle2 />
          </button>
        </ActionForm>
      )}
      {can.ask && (
        <DecisionRequest
          key={previous?.id ?? 'ask'}
          action={askDecision.bind(null, { ...target, replaces: history[0]?.version })}
          client={space.name}
          previous={previous}
        />
      )}
      {can.assign && (
        <Operation label="Riassegna" action={reassignRequest.bind(null, { ...target, expected: task.assignee })}>
          <Receiver people={people} client={space.name} />
        </Operation>
      )}
      {can.held && <Operation label="Segnala impedimento" action={settleRequest.bind(null, { ...target, outcome: 'fail' })} />}
      {can.cancel && <Operation label="Annulla incarico" action={settleRequest.bind(null, { ...target, outcome: 'cancel' })} danger />}
    </div>
  )
}
