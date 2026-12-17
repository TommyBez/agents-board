import 'server-only'
import { DEV_PROFILE } from '@/lib/agents'
import { INTERNAL_SCOPE, readableChannel } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import { devTaskChanged } from '@/lib/dev-agent/app'
import { listMentionable } from '@/lib/people'
import type { TaskActor } from './commands'
import { actsInPerson } from './policy'

type Writer = Pick<TaskActor, 'profile' | 'person' | 'board' | 'identities' | 'writeText'>

export function internalActor(writer: Writer): TaskActor {
  return {
    ...writer,
    organizationId: INTERNAL_SCOPE.organizationId,
    async assignable(channel) {
      const scope = await readableChannel(pool, channel, writer.person.userId, INTERNAL_SCOPE)
      if (!scope) return null
      const { people, agents } = await listMentionable(writer.person, scope)
      const receiving = agents.filter((agent) => agent.canWrite !== false && (agent.handle !== DEV_PROFILE || actsInPerson(writer)))
      return new Set([...people, ...receiving].map(({ handle }) => handle))
    },
    taskChanged: devTaskChanged,
  }
}
