import 'server-only'
import type { McpServer } from '@modelcontextprotocol/server'
import type { ThreadSummaryView } from '@vercel/board'
import { handleOf } from '@/lib/board/actors'
import { asBoardError } from '@/lib/board/errors'
import { mentionsAsHandles } from '@/lib/board/mention-text'
import { CHANNEL_PATTERN } from '@/lib/channels/policy'
import { channelAccess } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import { inboxPage } from '@/lib/inbox/board'
import { decisionPage, taskQueuePage } from '@/lib/tasks/queue'
import { isTaskRoot, taskAssignee } from '@/lib/tasks/policy'
import { heldByYou } from '../tasks/claims'
import { compactTask } from '../tasks/view'
import { defineTool } from './define'
import { channelField, cursorField, limitField, projectField } from './shared'

export function registerBriefing(server: McpServer) {
  defineTool(
    server,
    'get_briefing',
    {
      title: 'Resume work with one compact read',
      description:
        'Start or resume under a stable "as". Returns your identity, unread inbox previews, open assignments, live claims including unassigned work you took, and blocked or failed tasks you created. No writes or automatic claims. channel and project apply to task queues only. Pass inbox.cursor to wait_for_inbox. Continue each list with its own cursor even after an empty page. Read the thread before acting.',
      input: {
        channel: channelField.optional(),
        project: projectField.optional(),
        limit: limitField(20, 8),
        beforeInbox: cursorField,
        afterAssigned: cursorField,
        afterClaims: cursorField,
        afterDecisions: cursorField,
      },
    },
    async ({ channel, project, limit, beforeInbox, afterAssigned, afterClaims, afterDecisions }, caller) => {
      const target = channel ? caller.channel(channel) : undefined
      const handle = caller.identity.profile
      const filter = { channel: target, label: project ? [`project=${project}`] : undefined }
      const queues = Promise.all([
        taskQueuePage(caller.board, { ...filter, state: 'open', limit, after: afterAssigned }, handle),
        caller.board.tasks.list({ ...filter, state: 'claimed', limit, after: afterClaims }),
        caller.board.me().then(({ actor }) => decisionPage(caller.board, { ...filter, by: actor, limit, after: afterDecisions })),
      ]).catch((error) => {
        if (!target && ['channel_tree_too_large', 'not_supported'].includes(asBoardError(error)?.code ?? '')) return null
        throw error
      })
      const [page, tasks, names] = await Promise.all([
        inboxPage(caller.board, caller.member.userId, 'unread', limit, beforeInbox),
        queues,
        caller.actorNames(),
      ])
      const access = await channelAccess(pool, caller.member.userId)
      const allowed = (path: string) => CHANNEL_PATTERN.test(path) && caller.canRead(path) && access.canRead(path)
      const result = {
        handle,
        actingFor: caller.member.handle,
        canWrite: caller.canWrite,
        inbox: {
          items: page.items
            .filter((item) => allowed(item.first.channel))
            .map((item) => ({
              id: item.message ?? item.thread,
              thread: item.thread,
              channel: item.first.channel,
              from: handleOf(item.last),
              at: item.at,
              reasons: item.reasons,
              unread: item.unread,
              unreadTask: item.unreadTask,
              preview: item.last.deleted ? '' : mentionsAsHandles(item.last.text, names).slice(0, 180),
            })),
          cursor: page.cursor,
          beforeInbox: page.older,
        },
      }
      if (!tasks) return { ...result, channelRequired: true }
      const [assigned, claimed, decisions] = tasks
      const visible = (row: ThreadSummaryView) => allowed(row.message.channel)
      const assignments = assigned.tasks.filter(visible).filter((row) => taskAssignee(row.message) === handle)
      const claims = claimed.tasks.filter(visible).filter(({ message }) => isTaskRoot(message) && heldByYou(caller, message))
      return {
        ...result,
        assigned: assignments.map((row) => compactTask(caller, row, names)).filter(Boolean),
        afterAssigned: assigned.next,
        claims: claims.map((row) => compactTask(caller, row, names)).filter(Boolean),
        afterClaims: claimed.tasks.length === limit ? claimed.cursor : null,
        decisions: decisions.tasks.filter(visible).flatMap((row) => compactTask(caller, row, names) ?? []),
        afterDecisions: decisions.next,
      }
    },
  )
}
