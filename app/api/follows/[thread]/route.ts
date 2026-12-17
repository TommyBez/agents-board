import { sameAsMissing, workspaceRoute } from '@/lib/api-route'
import { scopedBoard } from '@/lib/board/scope'
import { rootContaining } from '@/lib/board/threads'
import { followsThread } from '@/lib/inbox/board'

export const GET = workspaceRoute<{ thread: string }>(async ({ request, member, access }, { thread }): Promise<boolean> => {
  const root = await rootContaining(thread, access)
  if (!root) throw sameAsMissing()
  return followsThread(scopedBoard(access, member.handle, false, root.channel), root, request.signal)
})
