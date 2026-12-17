import { invalid, sameAsMissing, workspaceRoute } from '@/lib/api-route'
import { MESSAGE_ID_PATTERN } from '@/lib/board/limits'
import { readThread } from '@/lib/messages/queries'
import type { ThreadPage } from '@/lib/workspace'

export const GET = workspaceRoute<{ id: string }>(async ({ member, query, access }, { id }): Promise<ThreadPage> => {
  const after = query.get('after') || undefined
  if (after && !MESSAGE_ID_PATTERN.test(after)) throw invalid()
  const thread = await readThread(id, member, access, after)
  if (!thread) throw sameAsMissing()
  return thread
})
