import 'server-only'
import type { ThreadSummaryView } from '@vercel/board'

import { handleOf } from '@/lib/board/actors'
import { needsChannel } from '@/lib/board/errors'
import { mentionsAsHandles } from '@/lib/board/mention-text'
import { inboxItem, inboxPage } from '@/lib/inbox/board'
import { fieldFilter } from '@/lib/tasks/labels'
import { holdsClaim, isTaskRoot } from '@/lib/tasks/permissions'
import { taskQueuePage } from '@/lib/tasks/queue'
import { stopOf } from '@/lib/tasks/stops'

import { callerActor } from '../tasks/access'
import { compactTask, PREVIEW_LENGTH } from '../tasks/view'
import { compactContext } from '../views'
import { defineTool } from './define'
import { connectionInfo } from './directory'
import { INBOX_ERRORS } from './inbox'
import { channelField, cursorField, limitField, projectField } from './shared'

export const briefingTools = [
  defineTool(
    'get_briefing',
    {
      title: 'Resume work with one compact read',
      description:
        'Start or resume under a stable "as". Returns your identity, unread inbox previews, open assignments, live claims including unassigned work you took, and under decisions the questions and formal decisions that wait for the person you act for. No writes or automatic claims. channel limits both the inbox and task queues. project limits tasks only. Pass inbox.cursor to wait_for_inbox with the same channel. Continue each list with its own cursor even after an empty page. Read the thread before acting.',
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
      target: { channel: 'channel' },
    },
    async ({ channel, project, limit, beforeInbox, afterAssigned, afterClaims, afterDecisions }, caller) => {
      const target = channel === undefined ? undefined : caller.channel(channel)
      const handle = caller.identity.profile
      const filter = { channel: target, label: fieldFilter({ project }).label }
      const readQueues = async () => {
        try {
          return await Promise.all([
            taskQueuePage(caller.board, { ...filter, state: 'open', limit, after: afterAssigned }, handle),
            taskQueuePage(caller.board, { ...filter, state: 'claimed', limit, after: afterClaims }),
            taskQueuePage(caller.board, { ...filter, state: 'blocked', limit, after: afterDecisions }),
          ])
        } catch (error) {
          if (target === undefined && needsChannel(error)) {
            return null
          }
          throw error
        }
      }
      const queues = readQueues()
      const [page, tasks, names, connection] = await Promise.all([
        inboxPage(caller.board, caller.access, 'unread', limit, beforeInbox),
        queues,
        caller.actorNames(),
        connectionInfo(caller),
      ])
      const live = await caller.access.recheck()
      const result = {
        ...connection,
        handle,
        actingFor: caller.member.handle,
        canWrite: caller.canWrite,
        inbox: {
          items: page.items.map((raw) => {
            const { id, thread, first, last, at, reasons, unread, unreadTask } = inboxItem(raw, (message) => ({
              channel: caller.access.at(message.channel).name,
              from: handleOf(message),
              preview: message.deleted ? '' : mentionsAsHandles(message.text, names).slice(0, PREVIEW_LENGTH),
            }))
            return { id, thread, channel: first.channel, from: last.from, at, reasons, unread, unreadTask, preview: last.preview }
          }),
          cursor: page.cursor,
          beforeInbox: page.older,
        },
      }
      if (!tasks) {
        return { ...result, channelRequired: true }
      }
      const [assigned, claimed, stopped] = tasks
      const visible = (row: ThreadSummaryView) => live.canRead(row.message.channel)
      const assignments = assigned.tasks.filter(visible)
      const actor = callerActor(caller)
      const claims = claimed.tasks.filter(visible).filter(({ message }) => isTaskRoot(message) && holdsClaim(actor, message))
      const blocked = stopped.tasks.filter(visible)
      const context = await compactContext(
        caller,
        [...assignments, ...blocked].map(({ message }) => message)
      )
      const waiting = blocked.filter(
        ({ message }) => isTaskRoot(message) && stopOf(message, context.decisions.get(message.id))?.waitsFor === caller.member.handle
      )
      return {
        ...result,
        assigned: assignments.map((row) => compactTask(caller, row, context)).filter(Boolean),
        afterAssigned: assigned.next,
        claims: claims.map((row) => compactTask(caller, row, context)).filter(Boolean),
        afterClaims: claimed.next,
        decisions: waiting.flatMap((row) => compactTask(caller, row, context) ?? []),
        afterDecisions: stopped.next,
      }
    }
  ),
]
