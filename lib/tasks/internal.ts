import 'server-only'
import { DEV_PROFILE } from '@/lib/agents'
import { devTaskChanged } from '@/lib/dev-agent/app'
import { mentionableIn } from '@/lib/people'
import { INTERNAL } from '@/lib/spaces/model'

import type { TaskActor, TaskWriter } from './commands'
import { actsInPerson } from './policy'

export const internalActor = <W extends TaskWriter>(writer: W): W & TaskActor => ({
  ...writer,
  organizationId: INTERNAL,
  async assignable(channel) {
    const directory = await mentionableIn(writer.person, channel)
    if (!directory) {
      return null
    }
    const receiving = directory.agents.filter((agent) => agent.canWrite !== false && (agent.handle !== DEV_PROFILE || actsInPerson(writer)))
    return new Set([...directory.people, ...receiving].map(({ handle }) => handle))
  },
  taskChanged: devTaskChanged,
})
