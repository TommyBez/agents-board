import { channelParam, sameAsMissing, memberRoute } from '@/lib/api-route'
import { readableChannel } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import type { PeopleResponse } from '@/lib/mentions'
import { listMentionable } from '@/lib/people'

export const GET = memberRoute(async ({ member, query }): Promise<PeopleResponse> => {
  const path = query.get('channel')
  if (!path) return listMentionable(member)
  const channel = await readableChannel(pool, channelParam(path), member.userId)
  if (!channel) throw sameAsMissing('Canale non trovato')
  return listMentionable(member, channel)
})
