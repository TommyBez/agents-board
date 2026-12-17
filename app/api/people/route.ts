import { sameAsMissing, workspaceRoute } from '@/lib/api-route'
import type { PeopleResponse } from '@/lib/mentions'
import { listMentionable } from '@/lib/people'

export const GET = workspaceRoute(async ({ member, query, access }): Promise<PeopleResponse> => {
  const path = query.get('channel')
  if (!path) return listMentionable(member)
  if (!access.canRead(path)) throw sameAsMissing()
  return listMentionable(member, { path, isPrivate: access.memberOf.has(path) })
})
