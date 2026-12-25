import { CircleHelp } from 'lucide-react'

import { ActionForm } from '@/components/ui/action-form'
import { Button } from '@/components/ui/button'
import { formatDate } from '@/lib/dates'
import { retryDecisionDelivery } from '@/lib/spaces/actions'
import { decisionOutcome } from '@/lib/spaces/decision-state'
import type { DecisionPhase } from '@/lib/spaces/decision-state'
import type { Decision } from '@/lib/spaces/decisions'
import { sideTitle } from '@/lib/spaces/model'
import type { SpaceIntro } from '@/lib/spaces/model'

import { DecisionForm } from './decision-form'
import { body, Panel, subheading } from './layouts'

const TITLES: Record<DecisionPhase, string> = {
  preparing: 'Decisione in attesa',
  waiting: 'Decisione in attesa',
  unassigned: 'Decisione in attesa',
  answered: 'Decisione registrata · ripresa in attesa',
  resumed: 'Decisione in attesa',
  revision: 'Modifiche richieste',
  expired: 'Serve una nuova proposta',
  superseded: 'Serve una nuova proposta',
}

interface DecisionCardProps {
  space: SpaceIntro
  record: Decision
  phase: DecisionPhase
  decides: boolean
  who: string
}

const decider = ({ handle }: Decision) => (handle === null ? 'Referente da indicare' : `@${handle}`)

export const DecisionCard = ({ space, record, phase, decides, who }: DecisionCardProps) => {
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
            {decider(record)} · {sideTitle(record.side, space.name)}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground text-xs">Visibile a</dt>
          <dd>{space.name} e il team</dd>
        </div>
        <div>
          <dt className="text-muted-foreground text-xs">Entro il</dt>
          <dd>{formatDate(record.expiresAt)}</dd>
        </div>
      </dl>
      {(phase === 'expired' || phase === 'unassigned' || phase === 'superseded') && (
        <p className={body}>Incarico sospeso fino alla nuova proposta.</p>
      )}
      {phase === 'answered' && (
        <>
          <p className={body}>Risposta salvata. Consegna non confermata.</p>
          {decides && (
            <ActionForm action={retryDecisionDelivery.bind(null, { space: space.path, decision: record.id })}>
              <Button label="Riprova consegna" type="submit" />
            </ActionForm>
          )}
        </>
      )}
      {phase === 'revision' && (
        <p className={body}>
          Serve una nuova proposta da {who}. {record.answer}
        </p>
      )}
      {asked && <DecisionForm space={space.path} key={record.id} id={record.id} version={record.version} />}
    </Panel>
  )
}

export const DecisionHistory = ({ history }: { history: Decision[] }) => (
  <details className="rounded-xl border bg-white p-4 text-sm">
    <summary className="font-medium">Storico decisioni · {history.length}</summary>
    {history.map((record) => (
      <div key={record.id} className="mt-3 space-y-1 border-t pt-3">
        <p className="font-semibold">
          v{record.version} · {record.question}
        </p>
        <p>{record.consequence}</p>
        <p className={body}>
          {decider(record)} · {decisionOutcome(record)} · {formatDate(record.decidedAt ?? record.createdAt)}
        </p>
        {record.answer !== null && record.answer !== '' && <p>{record.answer}</p>}
      </div>
    ))}
  </details>
)
