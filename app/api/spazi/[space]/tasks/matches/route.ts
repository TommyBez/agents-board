import { z } from 'zod'

import { MAX_HANDLE_INPUT } from '@/lib/accounts/handles'
import { channelIn, invalid, spaceRoute } from '@/lib/api-route'
import { PRIORITIES, validProject } from '@/lib/tasks/labels'
import { matchingTaskIds } from '@/lib/tasks/queries'

const filters = z.strictObject({
  state: z.enum(['ready', 'claimed', 'blocked', 'waiting', 'failed', 'done']).optional(),
  priority: z.enum(PRIORITIES).optional(),
  project: z.string().refine(validProject).optional(),
  person: z.string().min(1).max(MAX_HANDLE_INPUT).optional(),
  channel: z.string().min(1).optional(),
})

export const GET = spaceRoute(async ({ query, session }) => {
  const parsed = filters.safeParse(Object.fromEntries(query))
  if (!parsed.success || !query.size) {
    throw invalid()
  }
  const { channel, ...selected } = parsed.data
  return await matchingTaskIds(session, { ...selected, channel: channel === undefined ? undefined : channelIn(session, channel) })
})
