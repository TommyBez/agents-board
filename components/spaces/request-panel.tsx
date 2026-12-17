import type { ReactNode } from 'react'
import { ArrowRight, CheckCircle2, CircleHelp, Hand, Timer } from 'lucide-react'
import { MAX_TASK_RESULT } from '@/lib/board/limits'
import { formatDate } from '@/lib/dates'
import { nameVia } from '@/lib/mentions'
import {
  askDecision,
  cancelRequest,
  deliverResult,
  reassignRequest,
  releaseRequest,
  renewRequest,
  reportObstacle,
  retryRequest,
  takeRequest,
  turnIntoRequest,
} from '@/lib/spaces/actions'
import { MAX_EXPECTED_LABEL } from '@/lib/spaces/expected-result'
import { SIDES } from '@/lib/spaces/identity'
import { MAX_DECISION_TEXT } from '@/lib/spaces/limits'
import { sideTitle, type Participant, type SpaceIntro } from '@/lib/spaces/model'
import type { SharedThread } from '@/lib/spaces/thread'
import { body, link } from './panel'
import { RecipientSelect } from './recipient-select'
import { State } from './rows'
import { SpaceForm } from './space-form'

interface RequestPanelProps {
  space: SpaceIntro
  thread: SharedThread
  people: Participant[]
}

function Receiver({ space, people }: Pick<RequestPanelProps, 'space' | 'people'>) {
  return (
    <RecipientSelect
      label="Affida a"
      empty="Scegli il responsabile"
      people={people.filter((person) => person.canWrite)}
      client={space.name}
      name="to"
      required
      defaultValue=""
    />
  )
}

function Reason() {
  return (
    <label className="label">
      Motivo
      <textarea name="note" required maxLength={MAX_TASK_RESULT} className="field" />
    </label>
  )
}

function Operation({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details>
      <summary className="cursor-pointer text-sm font-medium text-muted-foreground">{label}</summary>
      {children}
    </details>
  )
}

function Promotion({ space, thread: { root }, people }: RequestPanelProps) {
  return (
    <details className="mt-4 border-t pt-3">
      <summary className={link}>
        Trasforma in incarico <ArrowRight size={15} />
      </summary>
      <SpaceForm
        action={turnIntoRequest.bind(null, { space: space.path, message: root.id, revision: root.revision })}
        className="mt-3 space-y-3"
      >
        <Receiver space={space} people={people} />
        <label className="label">
          Risultato atteso
          <textarea name="expected" className="field" maxLength={MAX_EXPECTED_LABEL} required />
        </label>
        <button className="button primary">Affida nello stesso thread</button>
      </SpaceForm>
    </details>
  )
}

export function RequestPanel({ space, thread, people }: RequestPanelProps) {
  const { task, progress, can, history } = thread
  if (!task) return can.promote && <Promotion space={space} thread={thread} people={people} />
  const owner = people.find((person) => person.handle === (task.claimedBy ?? task.assignee))
  const target = { space: space.path, task: task.id, epoch: task.epoch }
  const previous = task.state === 'blocked' ? history[0] : undefined
  return (
    <div className="mt-5 space-y-4 border-t pt-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <State {...progress} />
        {task.assignee && <span className="font-medium">{owner ? nameVia(owner) : '@' + task.assignee}</span>}
        {task.project && <span className={body}>· {task.project}</span>}
        {task.due && <span className={body}>Entro il {formatDate(new Date(task.due), 'day')}</span>}
      </div>
      {task.claimUntil && (
        <p className={'flex items-start gap-2 ' + body}>
          <Timer size={16} aria-hidden className="mt-1 shrink-0" />
          Presa in carico fino al {formatDate(new Date(task.claimUntil))}
        </p>
      )}
      {task.state === 'ready' && !owner && (
        <p className="text-sm text-destructive">Il destinatario non è più attivo. Serve un nuovo responsabile.</p>
      )}
      {task.result && (
        <div className="rounded-xl bg-emerald-50 p-4 text-emerald-950">
          <h2 className="mb-2 flex items-center gap-2 font-semibold">
            <CheckCircle2 size={17} />
            Risultato consegnato
          </h2>
          <p className="whitespace-pre-line text-[15px] leading-relaxed">{task.result}</p>
        </div>
      )}
      {task.reason && <p className="whitespace-pre-line rounded-lg bg-sidebar p-3 text-sm">{task.reason}</p>}
      <div className="flex flex-wrap gap-2 empty:hidden">
        {can.claim && (
          <SpaceForm action={takeRequest.bind(null, target)}>
            <button className="button primary">
              <Hand />
              Prendi in carico
            </button>
          </SpaceForm>
        )}
        {can.held && (
          <>
            <SpaceForm action={renewRequest.bind(null, target)}>
              <button className="button">Rinnova</button>
            </SpaceForm>
            <SpaceForm action={releaseRequest.bind(null, target)}>
              <button className="button">Rimetti in coda</button>
            </SpaceForm>
          </>
        )}
        {can.reopen && (
          <SpaceForm action={retryRequest.bind(null, target)}>
            <button className="button">Riprova</button>
          </SpaceForm>
        )}
      </div>
      {can.held && (
        <SpaceForm action={deliverResult.bind(null, target)} className="space-y-3 rounded-xl bg-sidebar p-4">
          <label className="label">
            Risultato finale
            <textarea name="note" className="field" required rows={3} maxLength={MAX_TASK_RESULT} placeholder="Sintesi della consegna" />
          </label>
          <button className="button primary">
            Consegna e chiudi <CheckCircle2 />
          </button>
        </SpaceForm>
      )}
      {can.ask && (
        <details key={previous?.id ?? 'ask'}>
          <summary className={link}>
            <CircleHelp size={15} />
            {previous ? 'Riformula la proposta' : 'Chiedi una decisione'}
          </summary>
          <SpaceForm action={askDecision.bind(null, { ...target, replaces: history[0]?.version })} className="mt-3 space-y-3">
            {previous && <p className={body}>Sostituisce la versione {previous.version}.</p>}
            <label className="label">
              A chi spetta la scelta?
              <select name="side" className="field" required defaultValue={previous?.side ?? ''}>
                <option value="">Scegli il referente</option>
                {SIDES.toReversed().map((side) => (
                  <option key={side} value={side}>
                    {sideTitle(side, space.name)}
                  </option>
                ))}
              </select>
            </label>
            <label className="label">
              Domanda
              <textarea defaultValue={previous?.question} name="question" className="field" required maxLength={MAX_DECISION_TEXT} />
            </label>
            <label className="label">
              Cosa succede se accetta?
              <textarea defaultValue={previous?.consequence} name="consequence" required className="field" maxLength={MAX_DECISION_TEXT} />
            </label>
            <button className="button primary">{previous ? 'Invia nuova proposta' : 'Sospendi e chiedi'}</button>
          </SpaceForm>
        </details>
      )}
      {can.assign && (
        <Operation label="Riassegna">
          <SpaceForm action={reassignRequest.bind(null, { ...target, expected: task.assignee })} className="mt-3 space-y-3">
            <Receiver space={space} people={people} />
            <Reason />
            <button className="button">Riassegna</button>
          </SpaceForm>
        </Operation>
      )}
      {can.held && (
        <Operation label="Segnala impedimento">
          <SpaceForm action={reportObstacle.bind(null, target)} className="mt-3 space-y-3">
            <Reason />
            <button className="button">Segnala impedimento</button>
          </SpaceForm>
        </Operation>
      )}
      {can.cancel && (
        <Operation label="Annulla incarico">
          <SpaceForm action={cancelRequest.bind(null, target)} className="mt-3 space-y-3">
            <Reason />
            <button className="button danger">Annulla incarico</button>
          </SpaceForm>
        </Operation>
      )}
    </div>
  )
}
