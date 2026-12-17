import { workspaceRoute } from '@/lib/api-route'
import { listChannels } from '@/lib/channels/directory'
import { listActors } from '@/lib/people'
import type { WorkspaceData } from '@/lib/workspace'

export const GET = workspaceRoute(async ({ member, access }): Promise<WorkspaceData> => {
  const [channels, actors] = await Promise.all([listChannels(access), listActors(member)])
  return { channels, actors }
})
