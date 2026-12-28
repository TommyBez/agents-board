import { CircleHelp } from 'lucide-react'

import { formatDate } from '@/lib/dates'
import { sideTitle } from '@/lib/spaces/model'
import { decisionOutcome, decisionPhase } from '@/lib/tasks/decision-state'
import type { DecisionPhase } from '@/lib/tasks/decision-state'
import type { Decision } from '@/lib/tasks/decisions'
import type { TaskPermissions } from '@/lib/tasks/permissions'

import type { Audience } from './audience'
import { DecisionForm, RetryForm, WithdrawForm } from './decision-form'
import { body, Panel, subheading } from './panel'

const TITLES: Record<DecisionPhase, string> = {
  preparing: 'Decisione in attesa',
  waiting: 'Decisione in attesa',
  answered: 'Decisione registrata · ripresa in attesa',
  resumed: 'Decisione in attesa',
  revision: 'Modifiche richieste',
  expired: 'Serve una nuova proposta',
  superseded: 'Serve una nuova proposta',
  withdrawn: 'Serve una nuova proposta',
}

interface TaskDecisionsProps {
  id: string
  epoch: number
  client: string
  history: Decision[]
  stopped: boolean
  can: Pick<TaskPermissions, 'frozen' | 'withdraw'>
  viewer: string | null
  who: string | null
  audience?: Audience
}

type DecisionCardProps = Omit<TaskDecisionsProps, 'history' | 'stopped'> & { record: Decision }

const DecisionCard = ({ id, epoch, client, record, can, viewer, who, audience }: DecisionCardProps) => {
  const phase = decisionPhase(record)
  const decides = record.handle === viewer
  const asked = decides && phase === 'waiting'
  return (
    <Panel className="space-y-4 border-amber-200 bg-amber-50/60 p-5 sm:p-6">
      <div className="flex items-start gap-2 text-sm font-semibold text-amber-950">
        <CircleHelp size={18} className="mt-0.5 shrink-0" />
        {asked ? 'Serve una tua risposta' : TITLES[phase]}
        <span className="ml-auto shrink-0 font-mono text-xs">v{record.version}</span>
      </div>
      <div>
        <h2 className={subheading}>{record.question}</h2>
        <p className="mt-2 text-[15px] leading-relaxed">{record.consequence}</p>
      </div>
      <dl className="grid grid-cols-2 gap-3 border-y border-amber-200 py-3 text-sm">
        <div>
          <dt className="text-muted-foreground text-xs">Chi chiede</dt>
          <dd>{who}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground text-xs">Chi decide</dt>
          <dd>
            @{record.handle} · {sideTitle(record.side, client)}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground text-xs">Visibile a</dt>
          <dd>Chi legge questo canale</dd>
        </div>
        <div>
          <dt className="text-muted-foreground text-xs">Entro il</dt>
          <dd>{formatDate(record.expiresAt)}</dd>
        </div>
      </dl>
      {(phase === 'expired' || phase === 'superseded' || phase === 'withdrawn') && (
        <p className={body}>Task fermo fino alla nuova proposta.</p>
      )}
      {phase === 'answered' && (
        <>
          <p className={body}>Risposta salvata. Consegna non confermata.</p>
          {decides && <RetryForm id={id} decision={record.id} />}
        </>
      )}
      {phase === 'revision' && (
        <p className={body}>
          Serve una nuova proposta da {who}. {record.answer}
        </p>
      )}
      {asked && <DecisionForm key={record.id} answer={{ id, decision: record.id, version: record.version }} audience={audience} />}
      {can.frozen && <p className={body}>Il task non si può modificare finché la proposta è in valutazione.</p>}
      {can.withdraw && <WithdrawForm id={id} epoch={epoch} />}
    </Panel>
  )
}

const DecisionHistory = ({ history }: { history: Decision[] }) => (
  <details className="rounded-xl border bg-white p-4 text-sm">
    <summary className="font-medium">Storico decisioni · {history.length}</summary>
    {history.map((record) => (
      <div key={record.id} className="mt-3 space-y-1 border-t pt-3">
        <p className="font-semibold">
          v{record.version} · {record.question}
        </p>
        <p>{record.consequence}</p>
        <p className={body}>
          @{record.handle} · {decisionOutcome(record)} · {formatDate(record.decidedAt ?? record.createdAt)}
        </p>
        {record.answer !== null && record.answer !== '' && <p>{record.answer}</p>}
      </div>
    ))}
  </details>
)

export const TaskDecisions = ({ history, stopped, ...shown }: TaskDecisionsProps) => {
  const record = history.at(0)
  if (!record) {
    return stopped && shown.can.withdraw && <WithdrawForm id={shown.id} epoch={shown.epoch} />
  }
  return (
    <>
      {(stopped || record.status === 'answered') && <DecisionCard {...shown} record={record} />}
      {(history.length > 1 || record.status !== 'waiting' || !stopped) && <DecisionHistory history={history} />}
    </>
  )
}
