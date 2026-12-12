import { actorHandle, type Identities } from '@/lib/board/actors'
import { isDevTask, mayManageTask, taskAssignee, type TaskRoot } from './policy'

export type TaskViewer = { userId: string; handle: string; isAdmin: boolean }

export function taskPermissions(root: TaskRoot, viewer: TaskViewer, identities: Identities) {
  const author = actorHandle(root.task.by)
  const viewerIsCreator = author === viewer.handle
  const viewerMayManage = mayManageTask(viewer, root)
  const assigned = taskAssignee(root)
  const { claim } = root.task
  return {
    viewerIsCreator,
    viewerMayManage,
    // A person can answer a hold placed on work created by their own MCP agent.
    viewerCanDecide: viewerMayManage && (viewerIsCreator || identities.get(author)?.userId === viewer.userId || isDevTask(root)),
    viewerMayClaim: viewerMayManage && !isDevTask(root) && (!assigned || assigned === viewer.handle),
    viewerOwnsClaim: Boolean(claim && actorHandle(claim.actor) === viewer.handle && Date.parse(claim.until) > Date.now()),
  }
}
