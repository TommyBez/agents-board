import { sameAsMissing, memberRoute } from '@/lib/api-route'
import { scopedBoard } from '@/lib/board/scope'
import { readableThread } from '@/lib/board/threads'
import { channelAccess } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import { followsThread } from '@/lib/inbox/board'

export const GET = memberRoute<{ thread: string }>(async ({ request, member }, { thread }): Promise<boolean> => {
  const access = await channelAccess(pool, member.userId)
  const root = (await readableThread(thread, access, { limit: 1 }))?.message
  if (!root) throw sameAsMissing('Conversazione non disponibile.')
  return followsThread(scopedBoard(access, member.handle, false, root.channel), root, request.signal)
})
