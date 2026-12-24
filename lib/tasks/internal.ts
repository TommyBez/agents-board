import 'server-only'
import type { ChannelAccess } from '@/lib/channels/visibility'
import { devTaskChanged } from '@/lib/dev-agent/app'
import { participants } from '@/lib/spaces/directory'
import { INTERNAL } from '@/lib/spaces/identity'

import type { TaskActor } from './commands'

type Writer = Pick<TaskActor, 'profile' | 'person' | 'board' | 'identities' | 'writeText'>

export const internalActor = (writer: Writer, live: () => Promise<ChannelAccess>, agents?: ReadonlySet<string>): TaskActor => ({
  ...writer,
  organizationId: INTERNAL,
  async assignable(path) {
    const access = await live()
    const people = await participants({ id: INTERNAL }, { channel: access.at(path), agents })
    return new Set(people.filter(({ canWrite }) => canWrite).map(({ handle }) => handle))
  },
  taskChanged: devTaskChanged,
})
