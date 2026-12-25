import 'server-only'
import type { ThreadSummaryView } from '@vercel/board'

import { handleOf } from '@/lib/board/actors'
import { needsChannel } from '@/lib/board/errors'
import { mentionsAsHandles } from '@/lib/board/mention-text'
import { inboxItem, inboxPage } from '@/lib/inbox/board'
import { fieldFilter } from '@/lib/tasks/labels'
import { holdsClaim, isTaskRoot } from '@/lib/tasks/policy'
import { decisionPage, taskQueuePage } from '@/lib/tasks/queue'

import { compactTask, PREVIEW_LENGTH } from '../tasks/view'
import { viewContext } from '../views'
import { defineTool } from './define'
import { connectionInfo } from './directory'
import { INBOX_ERRORS } from './inbox'
import { channelField, cursorField, limitField, projectField } from './shared'

export const briefingTools = {
  get_briefing: defineTool({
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
    shared: {},
    run: async ({ channel, project, limit, beforeInbox, afterAssigned, afterClaims, afterDecisions }, caller) => {
      const target = caller.channel(channel) ?? caller.space?.path
      const handle = caller.profile
      const filter = { channel: target, label: fieldFilter({ project }).label }
      const readQueues = async () => {
        try {
          return await Promise.all([
            taskQueuePage(caller.board, { ...filter, state: 'open', limit, after: afterAssigned }, handle),
            taskQueuePage(caller.board, { ...filter, state: 'claimed', limit, after: afterClaims }),
            caller.board
              .me()
              .then(async ({ actor }) => await decisionPage(caller.board, { ...filter, by: actor, limit, after: afterDecisions })),
          ])
        } catch (error) {
          if (target === undefined && needsChannel(error)) {
            return null
          }
          throw error
        }
      }
      const [page, tasks, context, connection] = await Promise.all([
        inboxPage(caller.board, caller.access, 'unread', limit, beforeInbox),
        readQueues(),
        viewContext(caller, []),
        connectionInfo(caller),
      ])
      const { canRead: allowed } = await caller.access.recheck()
      const result = {
        ...connection,
        handle,
        actingFor: caller.person.handle,
        canWrite: caller.canWrite,
        inbox: {
          items: page.items.map((raw) => {
            const { first, last, unreadFrom, snoozed, ...item } = inboxItem(raw, (message) => message)
            const preview = last.deleted ? '' : mentionsAsHandles(last.text, context.names).slice(0, PREVIEW_LENGTH)
            return { ...item, channel: first.channel, from: handleOf(last), preview }
          }),
          cursor: page.cursor,
          beforeInbox: page.older,
        },
      }
      if (!tasks) {
        return { ...result, channelRequired: true }
      }
      const [assigned, claimed, decisions] = tasks
      const compact = (rows: ThreadSummaryView[]) =>
        rows.filter(({ message }) => allowed(message.channel)).flatMap((row) => compactTask(caller, row, context) ?? [])
      return {
        ...result,
        assigned: compact(assigned.tasks),
        afterAssigned: assigned.next,
        claims: compact(claimed.tasks.filter(({ message }) => isTaskRoot(message) && holdsClaim(caller, message))),
        afterClaims: claimed.next,
        decisions: compact(decisions.tasks),
        afterDecisions: decisions.next,
      }
    },
  }),
}
