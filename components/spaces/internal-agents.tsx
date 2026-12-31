import { Panel, subheading } from '@/components/ui/panel'
import { AGENT_LEVELS, INTERNAL_AGENTS } from '@/lib/agents'
import { db } from '@/lib/db'
import { isShared } from '@/lib/spaces/identity'
import { levelsIn } from '@/lib/spaces/internal-agents'
import type { Space } from '@/lib/spaces/model'

import { AgentLevelForm } from './agent-level-form'
import { PARTICIPANT_ROW } from './layouts'
import { PersonLine } from './person-line'

export const InternalAgents = async ({ space }: { space: Space }) => {
  const levels = await levelsIn(db, space.id)
  const offered = AGENT_LEVELS.filter((level) => level !== 'everyone' || isShared(space))
  return (
    <Panel>
      <h3 className={`border-b p-5 sm:px-6 ${subheading}`}>Internal agents</h3>
      <ul className="divide-y">
        {INTERNAL_AGENTS.map((agent) => (
          <li key={agent.handle} className={`flex flex-wrap items-center justify-between gap-3 ${PARTICIPANT_ROW}`}>
            <PersonLine person={agent} detail={`@${agent.handle} · ${agent.role}`} />
            <AgentLevelForm
              space={space.path}
              handle={agent.handle}
              name={agent.name}
              levels={offered}
              current={levels.get(agent.handle) ?? 'disabled'}
            />
          </li>
        ))}
      </ul>
    </Panel>
  )
}
