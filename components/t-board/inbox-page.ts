import { z } from 'zod/mini'

import type { InboxPage, InboxRow } from '@/lib/inbox/model'
import { TASK_STATES } from '@/lib/tasks/state'
import type { ChatMessage } from '@/lib/types'

const author = z.object({
  handle: z.string(),
  name: z.string(),
  kind: z.enum(['human', 'agent', 'external-agent']),
  via: z.optional(z.string()),
  listed: z.boolean(),
})

const stop = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('question'), waitsFor: z.nullable(z.string()) }),
  z.object({ kind: z.literal('decision'), waitsFor: z.string() }),
  z.object({ kind: z.enum(['delivery', 'proposal', 'edited']), waitsFor: z.null() }),
])

const message: z.ZodMiniType<ChatMessage> = z.object({
  id: z.string(),
  channel: z.string(),
  text: z.string(),
  re: z.nullable(z.string()),
  createdAt: z.string(),
  editedAt: z.nullable(z.string()),
  author,
  reactions: z.array(z.object({ emoji: z.string(), count: z.number(), mine: z.boolean() })),
  revision: z.number(),
  deleted: z.boolean(),
  attachments: z.array(z.object({ id: z.string(), name: z.string(), type: z.string(), size: z.number() })),
  viewerMayEdit: z.boolean(),
  task: z.nullable(
    z.object({
      state: z.enum(TASK_STATES),
      stop: z.nullable(stop),
      waitsForYou: z.boolean(),
      assignee: z.nullable(author),
      project: z.string(),
    })
  ),
})

const inboxRow: z.ZodMiniType<InboxRow> = z.object({
  version: z.number(),
  id: z.string(),
  thread: z.string(),
  first: message,
  last: message,
  reasons: z.array(z.string()),
  unread: z.number(),
  unreadFrom: z.nullable(z.string()),
  unreadTask: z.nullable(z.enum(['assigned', 'ready'])),
  snoozed: z.nullable(z.string()),
  at: z.string(),
})

export const inboxPageSchema: z.ZodMiniType<InboxPage> = z.object({
  feed: z.nullable(z.string()),
  items: z.array(inboxRow),
  next: z.nullable(z.string()),
})
