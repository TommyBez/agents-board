import { CircleHelp } from 'lucide-react'

import { formatDate } from '@/lib/dates'
import { sideTitle } from '@/lib/spaces/model'
import { askTitle, decisionHistoryView, decisionNextStep, decisionOutcome, decisionPhase } from '@/lib/tasks/decision-state'
import type { DecisionPhase, RecoveryPermissions } from '@/lib/tasks/decision-state'
import type { Decision, DecisionSide } from '@/lib/tasks/decisions'
import type { TaskPermissions } from '@/lib/tasks/permissions'

import type { Audience } from './audience'
import { ContactRecoveryNotice, DecisionForm, RetryForm, WithdrawForm } from './decision-form'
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

interface TaskDecisionsProps extends RecoveryPermissions {
  id: string
  epoch: number
  space: string
  channel: string
  client: string
  history: Decision[]
  sides: DecisionSide[]
  stopped: boolean
  can: Pick<TaskPermissions, 'ask' | 'frozen' | 'withdraw'>
  viewer: string | null
  who: string | null
  audience?: Audience
  onNewVersion: () => void
}

type DecisionCardProps = Omit<TaskDecisionsProps, 'history' | 'stopped'> & { record: Decision }

const DecisionCard = ({
  id,
  epoch,
  space,
  channel,
  client,
  record,
  sides,
  can,
  viewer,
  who,
  audience,
  canAddToChannel,
  canManageAccess,
  onNewVersion,
}: DecisionCardProps) => {
  const phase = decisionPhase(record)
  const decides = record.handle === viewer
  const next = decisionNextStep({
    phase,
    recordSide: record.side,
    decides,
    canAsk: can.ask,
    viewer,
    sides,
    permissions: { canAddToChannel, canManageAccess },
  })
  return (
    <Panel className="space-y-4 border-amber-200 bg-amber-50/60 p-5 sm:p-6">
      <div className="flex items-start gap-2 text-sm font-semibold text-amber-950">
        <CircleHelp size={18} className="mt-0.5 shrink-0" />
        {next.kind === 'answer' ? 'Serve una tua risposta' : TITLES[phase]}
        <span className="ml-auto shrink-0 font-mono text-xs">v{record.version}</span>
      </div>
      <div>
        <h2 className={subheading}>{record.question}</h2>
        <p className="mt-2 text-[15px] leading-relaxed">{record.consequence}</p>
      </div>
      <dl className="grid grid-cols-2 gap-3 border-y border-amber-200 py-3 text-sm sm:grid-cols-3">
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
          <dt className="text-muted-foreground text-xs">Entro il</dt>
          <dd>{formatDate(record.expiresAt)}</dd>
        </div>
      </dl>
      {(phase === 'expired' || phase === 'superseded' || phase === 'withdrawn') && (
        <p className={body}>Task fermo fino alla nuova proposta.</p>
      )}
      {phase === 'answered' && <p className={body}>Risposta salvata. Consegna non confermata.</p>}
      {phase === 'revision' && (
        <p className={body}>
          Serve una nuova proposta da {who}. {record.answer}
        </p>
      )}
      {next.kind === 'answer' && (
        <DecisionForm key={record.id} answer={{ id, decision: record.id, version: record.version }} audience={audience} />
      )}
      {next.kind === 'retry' && <RetryForm id={id} decision={record.id} primary />}
      {next.kind === 'new-version' && (
        <div className="space-y-3">
          <button type="button" className="button primary" onClick={onNewVersion}>
            {askTitle(true)}
          </button>
          {next.recovery.map((recovery) => (
            <ContactRecoveryNotice key={recovery.side} recovery={recovery} client={client} space={space} channel={channel} />
          ))}
        </div>
      )}
      {next.kind === 'recover' && (
        <div className="space-y-3">
          {next.recovery.map((recovery) => (
            <ContactRecoveryNotice key={recovery.side} recovery={recovery} client={client} space={space} channel={channel} primary />
          ))}
        </div>
      )}
      {next.kind === 'wait' && next.canRevise && (
        <button type="button" className="button" onClick={onNewVersion}>
          {askTitle(true)}
        </button>
      )}
      {can.frozen && <p className={body}>Il task non si può modificare finché la proposta è in valutazione.</p>}
      {can.withdraw && <WithdrawForm id={id} epoch={epoch} />}
    </Panel>
  )
}

const DecisionHistory = ({ history, title }: { history: readonly Decision[]; title: string }) => (
  <details className="rounded-xl border bg-white p-4 text-sm">
    <summary className="font-medium">
      {title} · {history.length}
    </summary>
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
  const { card, past, title } = decisionHistoryView(history, stopped)
  if (!card && past.length === 0) {
    return stopped && shown.can.withdraw && <WithdrawForm id={shown.id} epoch={shown.epoch} />
  }
  return (
    <>
      {card && <DecisionCard {...shown} record={card} />}
      {past.length > 0 && <DecisionHistory history={past} title={title} />}
    </>
  )
}
