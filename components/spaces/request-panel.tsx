import { ArrowRight, CheckCircle2, CircleHelp, Hand, Timer } from 'lucide-react'
import type { ReactNode } from 'react'

import { ActionForm } from '@/components/ui/action-form'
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
import type { Participant, SpaceIntro } from '@/lib/spaces/model'
import type { SharedThread } from '@/lib/spaces/thread'

import { body, link } from './panel'
import { DecisionRequestForm, DeliveryForm, PromotionForm, ReasonForm } from './request-forms'
import { State } from './rows'

interface RequestPanelProps {
  space: SpaceIntro
  thread: SharedThread
  people: Participant[]
}

const Operation = ({ label, children }: { label: string; children: ReactNode }) => (
  <details>
    <summary className="text-muted-foreground cursor-pointer text-sm font-medium">{label}</summary>
    {children}
  </details>
)

const Promotion = ({ space, thread: { root }, people }: RequestPanelProps) => (
  <details className="mt-4 border-t pt-3">
    <summary className={link}>
      Trasforma in incarico <ArrowRight size={15} />
    </summary>
    <PromotionForm
      action={turnIntoRequest.bind(null, { space: space.path, message: root.id, revision: root.revision })}
      people={writers(people)}
      client={space.name}
    />
  </details>
)

const writers = (people: Participant[]): Participant[] => people.filter((person) => person.canWrite)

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

export const RequestPanel = ({ space, thread, people }: RequestPanelProps) => {
  const { task, progress, can, history } = thread
  if (!task) {
    return can.promote && <Promotion space={space} thread={thread} people={people} />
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
          <ActionForm action={takeRequest.bind(null, target)}>
            <button type="submit" className="button primary">
              <Hand />
              Prendi in carico
            </button>
          </ActionForm>
        )}
        {can.held && (
          <>
            <ActionForm action={renewRequest.bind(null, target)}>
              <button type="submit" className="button">
                Rinnova
              </button>
            </ActionForm>
            <ActionForm action={releaseRequest.bind(null, target)}>
              <button type="submit" className="button">
                Rimetti in coda
              </button>
            </ActionForm>
          </>
        )}
        {can.reopen && (
          <ActionForm action={retryRequest.bind(null, target)}>
            <button type="submit" className="button">
              Riprova
            </button>
          </ActionForm>
        )}
      </div>
      {can.held && <DeliveryForm action={deliverResult.bind(null, target)} />}
      {can.ask && (
        <details key={previous?.id ?? 'ask'}>
          <summary className={link}>
            <CircleHelp size={15} />
            {previous ? 'Riformula la proposta' : 'Chiedi una decisione'}
          </summary>
          <DecisionRequestForm
            action={askDecision.bind(null, { ...target, replaces: history[0]?.version })}
            client={space.name}
            previous={previous}
          />
        </details>
      )}
      {can.assign && (
        <Operation label="Riassegna">
          <ReasonForm
            action={reassignRequest.bind(null, { ...target, expected: task.assignee })}
            submit="Riassegna"
            receivers={{ people: writers(people), client: space.name }}
          />
        </Operation>
      )}
      {can.held && (
        <Operation label="Segnala impedimento">
          <ReasonForm action={reportObstacle.bind(null, target)} submit="Segnala impedimento" />
        </Operation>
      )}
      {can.cancel && (
        <Operation label="Annulla incarico">
          <ReasonForm action={cancelRequest.bind(null, target)} submit="Annulla incarico" danger />
        </Operation>
      )}
    </div>
  )
}
