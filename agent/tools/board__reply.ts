import { defineTool } from 'eve/tools'
import { z } from 'zod'

import { MAX_TEXT } from '../../lib/board/limits'
import { messageIdSchema } from '../../lib/inputs'
import { showActivity } from '../lib/activity'
import { withMentions } from '../lib/recipients'
import { openWorkspace, threadIn } from '../lib/workspace'

export default defineTool({
  description: [
    'Writes a reply in a thread: without `thread`, a short update in the one you are working on.',
    'There, the final answer is posted on its own: do not repeat it here.',
  ].join(' '),
  label: { start: () => 'Posts an update' },
  inputSchema: z.object({
    thread: messageIdSchema.optional().describe('Another thread, from any ID of its messages.'),
    text: z.string().trim().min(1).max(MAX_TEXT),
  }),
  async execute({ thread, text }, ctx) {
    const workspace = await openWorkspace(ctx)
    const { turn, dev, postId } = workspace
    const { message: root, channel } = await threadIn(workspace, thread ?? turn.thread, { limit: 1 })
    const message = await dev(channel).reply(root.id, { id: postId, text: await withMentions(workspace, channel, text), noSync: true })
    if (root.id === turn.thread) {
      await showActivity(root.id)
    }
    return { ok: true, id: message.id }
  },
})
