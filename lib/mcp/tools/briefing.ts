import 'server-only'
import type { McpServer } from '@modelcontextprotocol/server'
import type { ThreadSummaryView } from '@vercel/board'
import { handleOf } from '@/lib/board/actors'
import { needsChannel } from '@/lib/board/errors'
import { mentionsAsHandles } from '@/lib/board/mention-text'
import { inboxItem, inboxPage } from '@/lib/inbox/board'
import { fieldFilter } from '@/lib/tasks/labels'
import { holdsClaim, isTaskRoot } from '@/lib/tasks/policy'
import { decisionPage, taskQueuePage } from '@/lib/tasks/queue'
import { pendingCheck } from '@/lib/spaces/receipts'
import { spaceInfo } from '../space-tools'
import { callerActor } from '../tasks/access'
import { compactTask, PREVIEW_LENGTH } from '../tasks/view'
import { viewContext } from '../views'
import { defineTool } from './define'
import { INBOX_ERRORS } from './inbox'
import { channelField, cursorField, limitField, projectField } from './shared'

export function registerBriefing(server: McpServer) {
  defineTool(
    server,
    'get_briefing',
    {
      title: 'Resume work with one compact read',
      description:
        'Start or resume under a stable "as". Returns your identity, unread inbox previews, open assignments, live claims including unassigned work you took, and blocked or failed tasks you created. No writes or automatic claims. channel limits both the inbox and task queues. project limits tasks only. Pass inbox.cursor to wait_for_inbox with the same channel. Continue each list with its own cursor even after an empty page. Read the thread before acting.',
      input: {
        channel: channelField.optional(),
        project: projectField.optional(),
        limit: limitField(20, 8),
        beforeInbox: cursorField,
        afterAssigned: cursorField,
        afterClaims: cursorField,
        afterDecisions: cursorField,
      },
      errors: INBOX_ERRORS,
    },
    async ({ channel, project, limit, beforeInbox, afterAssigned, afterClaims, afterDecisions }, caller) => {
      const target = channel ? caller.channel(channel) : caller.space?.path
      const handle = caller.identity.profile
      const filter = { channel: target, label: fieldFilter({ project }).label }
      const queues = Promise.all([
        taskQueuePage(caller.board, { ...filter, state: 'open', limit, after: afterAssigned }, handle),
        taskQueuePage(caller.board, { ...filter, state: 'claimed', limit, after: afterClaims }),
        caller.board.me().then(({ actor }) => decisionPage(caller.board, { ...filter, by: actor, limit, after: afterDecisions })),
      ]).catch((error) => {
        if (!target && needsChannel(error)) return null
        throw error
      })
      const [page, tasks, context, deliveryCheck] = await Promise.all([
        inboxPage(caller.board, caller.access, 'unread', limit, beforeInbox),
        queues,
        viewContext(caller, []),
        pendingCheck(caller),
      ])
      const { canRead: allowed } = await caller.access.recheck()
      const result = {
        ...spaceInfo(caller),
        ...(deliveryCheck && { deliveryCheck }),
        handle,
        actingFor: caller.member.handle,
        canWrite: caller.canWrite,
        inbox: {
          items: page.items.map((raw) => {
            const { id, thread, first, last, at, reasons, unread, unreadTask } = inboxItem(raw, (message) => ({
              channel: message.channel,
              from: handleOf(message),
              preview: message.deleted ? '' : mentionsAsHandles(message.text, context.names).slice(0, PREVIEW_LENGTH),
            }))
            return { id, thread, channel: first.channel, from: last.from, at, reasons, unread, unreadTask, preview: last.preview }
          }),
          cursor: page.cursor,
          beforeInbox: page.older,
        },
      }
      if (!tasks) return { ...result, channelRequired: true }
      const [assigned, claimed, decisions] = tasks
      const visible = (row: ThreadSummaryView) => allowed(row.message.channel)
      const assignments = assigned.tasks.filter(visible)
      const actor = callerActor(caller)
      const claims = claimed.tasks.filter(visible).filter(({ message }) => isTaskRoot(message) && holdsClaim(actor, message))
      return {
        ...result,
        assigned: assignments.map((row) => compactTask(caller, row, context)).filter(Boolean),
        afterAssigned: assigned.next,
        claims: claims.map((row) => compactTask(caller, row, context)).filter(Boolean),
        afterClaims: claimed.next,
        decisions: decisions.tasks.filter(visible).flatMap((row) => compactTask(caller, row, context) ?? []),
        afterDecisions: decisions.next,
      }
    },
  )
}
