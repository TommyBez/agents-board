import 'server-only'
import { listChannels } from './channels/directory'
import { listActors } from './people'
import type { SessionMember } from './session'
import type { WorkspaceData } from './workspace'

export async function loadWorkspace(viewer: SessionMember): Promise<WorkspaceData> {
  const [channels, actors] = await Promise.all([listChannels(viewer.userId), listActors(viewer)])
  return { channels, actors }
}
