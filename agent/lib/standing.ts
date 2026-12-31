import { and, eq } from 'drizzle-orm'

import { DEV_PROFILE } from '../../lib/agents'
import { channelColumns, channelMembership } from '../../lib/channels/visibility'
import type { Channel } from '../../lib/channels/visibility'
import type { Database } from '../../lib/db/database'
import { giversOf } from '../../lib/spaces/internal-agents'

export type DevChannel = Channel & { organizationId: string; spaceName: string }

export interface Giver {
  userId: string
  handle: string
}

type Standing = { ok: true; giver: Giver; place: DevChannel } | { ok: false; reason: string }

export const devChannelColumns = {
  ...channelColumns,
  organizationId: channelMembership.organizationId,
  spaceName: channelMembership.spaceName,
}

export const standingOf = async (db: Database, userId: string, channel: string): Promise<Standing> => {
  const places = await db
    .select(devChannelColumns)
    .from(channelMembership)
    .where(and(eq(channelMembership.path, channel), eq(channelMembership.userId, userId)))
  const place = places.at(0)
  if (!place) {
    return { ok: false, reason: 'The person who gave you this work can no longer read this channel.' }
  }
  const givers = await giversOf(db, DEV_PROFILE, place.organizationId)
  const giver = givers.find((person) => person.userId === userId)
  return giver
    ? { ok: true, giver, place }
    : { ok: false, reason: 'The person who gave you this work can no longer give you work in this space.' }
}
