import { ActionForm } from '@/components/ui/action-form'
import { body, Panel, subheading } from '@/components/ui/panel'
import { AGENT_LEVELS, INTERNAL_AGENTS } from '@/lib/agents'
import type { AgentLevel } from '@/lib/agents'
import { db } from '@/lib/db'
import { setAgentLevel } from '@/lib/spaces/actions'
import { isShared } from '@/lib/spaces/identity'
import { levelsIn } from '@/lib/spaces/internal-agents'
import type { Space } from '@/lib/spaces/model'
import { cn } from '@/lib/utils'

import { PARTICIPANT_ROW } from './layouts'
import { PersonLine } from './person-line'

const LEVELS: Record<AgentLevel, { name: string; effect: string }> = {
  disabled: { name: 'Disabilitato', effect: 'Nessuno può dargli lavoro e non compare tra i suggerimenti.' },
  administrator: { name: 'Solo amministratore', effect: 'Solo tu.' },
  team: { name: 'Team', effect: 'Le persone del Team di questo spazio.' },
  everyone: { name: 'Team e Cliente', effect: 'Tutte le persone di questo spazio.' },
}

const Level = ({ level, current }: { level: AgentLevel; current: boolean }) => {
  const { name, effect } = LEVELS[level]
  return (
    <label
      className={cn(
        'flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border bg-white px-3 py-2 text-sm',
        'has-checked:border-primary has-checked:ring-primary has-checked:ring-1'
      )}
    >
      <input type="radio" name="level" value={level} defaultChecked={current} required className="accent-primary mt-0.5 size-4 shrink-0" />
      <span className="min-w-0">
        <strong className="block font-medium">{name}</strong>
        <span className="text-muted-foreground text-[13px] leading-relaxed">{effect}</span>
      </span>
    </label>
  )
}

export const InternalAgents = async ({ space }: { space: Space }) => {
  const levels = await levelsIn(db, space.id)
  const offered = AGENT_LEVELS.filter((level) => level !== 'everyone' || isShared(space))
  return (
    <Panel>
      <div className="space-y-1.5 border-b p-5 sm:p-6">
        <h2 className={subheading}>Agenti interni</h2>
        <p className={body}>
          Scegli chi può dare lavoro agli agenti di T-Board in questo spazio: menzionarli, assegnare loro un task, rispondere alle loro
          domande, farli riprovare.
        </p>
      </div>
      <ul className="divide-y">
        {INTERNAL_AGENTS.map((agent) => (
          <li key={agent.handle} className={`space-y-4 ${PARTICIPANT_ROW}`}>
            <PersonLine person={agent} detail={`@${agent.handle} · ${agent.role}`} />
            <ActionForm action={setAgentLevel.bind(null, { space: space.path, agent: agent.handle })} className="space-y-3">
              <fieldset className="space-y-2">
                <legend className="sr-only">Chi può dare lavoro a {agent.name}</legend>
                {offered.map((level) => (
                  <Level key={level} level={level} current={levels.get(agent.handle) === level} />
                ))}
              </fieldset>
              <p className={body}>
                Se riduci il livello, si ferma il lavoro chiesto da chi non può più dargliene. I suoi task tornano senza responsabile.
              </p>
              <button type="submit" className="button primary min-h-10">
                Salva
              </button>
            </ActionForm>
          </li>
        ))}
      </ul>
    </Panel>
  )
}
