import 'server-only'
import type { Mentioned, MessageView, Written } from '@vercel/board'
import { mentionedActors } from '@vercel/board/schemas'
import { z } from 'zod'

import { actorHandle } from '@/lib/board/connection'
import { db } from '@/lib/db'
import { REACTIONS } from '@/lib/messages/reactions'
import { MAX_STATUS } from '@/lib/messages/typing'
import { isShared } from '@/lib/spaces/identity'
import { followTask, labelTask } from '@/lib/tasks/commands'
import { isUnderEvaluation } from '@/lib/tasks/decisions'
import { TaskRefusalError } from '@/lib/tasks/outcomes'
import { instructsDev, isTaskRoot } from '@/lib/tasks/permissions'

import { attachmentsField, uploadAttachments } from '../attachments'
import type { Caller } from '../context'
import { ToolError } from '../errors'
import { SAME_KEY_ON_RETRY } from '../instructions'
import { callerActor } from '../tasks/access'
import { messageView, viewContext } from '../views'
import { defineTool } from './define'
import {
  channelField,
  idempotencyField,
  idempotentId,
  idString,
  labelsField,
  handleField,
  messageIdField,
  noSyncField,
  requiredIdempotencyField,
  reservedLabelIssue,
  textField,
  labelKeyField,
  labelValueField,
} from './shared'

const messageInput = z.object({
  text: textField,
  to: handleField
    .trim()
    .min(1)
    .optional()
    .describe('Mention this exact handle from list_people. Fails before posting if unavailable. The message stays visible to the channel.'),
  labels: labelsField,
  attachments: attachmentsField,
  noSync: noSyncField,
  idempotencyKey: idempotencyField,
})

const messagePayload = async (caller: Caller, channel: string, input: z.infer<typeof messageInput>) => {
  const text = await caller.writeText(channel, input.text, input.to)
  const files = await uploadAttachments(caller, input.attachments)
  if (files || isShared(caller.space)) {
    const access = await caller.live()
    if (!access.canRead(channel)) {
      throw new ToolError('not_found', 'Channel unavailable.')
    }
  }
  return {
    text,
    labels: input.labels,
    id: input.idempotencyKey === undefined ? undefined : idempotentId(caller, input.idempotencyKey),
    ...(files ? { attachments: files } : {}),
    ...(isShared(caller.space) || input.noSync === true ? { noSync: true } : {}),
  }
}

const mentionDetails = (text: string, mentions: Mentioned[] = []) => {
  const resolved = new Set(mentions.map((mention) => mention.actor?.id))
  const exact = mentionedActors(text)
    .filter((actor) => !resolved.has(actor))
    .map((actor) => ({
      written: `@${actorHandle(actor)}`,
      resolvedTo: actorHandle(actor),
    }))
  const rows = mentions.map((mention) => ({
    written: mention.written,
    resolvedTo: mention.actor ? actorHandle(mention.actor.handle) : null,
    ...(mention.actor ? {} : { candidates: mention.candidates.map((candidate) => actorHandle(candidate.handle)) }),
  }))
  return exact.length || rows.length ? { mentions: [...exact, ...rows] } : {}
}

const postedMessage = async (caller: Caller, written: Written<MessageView>) => ({
  message: messageView(written, await viewContext(caller, [written])),
  ...mentionDetails(written.text, isShared(caller.space) ? [] : written.mentions),
})

const revisionField = z
  .number()
  .int()
  .min(0)
  .optional()
  .describe('The `revision` of the message as you read it: the change is refused if someone changed it since.')

export const writingTools = [
  defineTool(
    'show_status',
    {
      title: 'Show a temporary thread status',
      description:
        'Signal work in progress without adding a message. Visible to readers and any synced platforms until you post in this thread or the lease expires. Omit status for typing. This does not claim a task or renew a claim.',
      input: {
        id: messageIdField,
        status: z.string().trim().min(1).max(MAX_STATUS).optional(),
        lease: z.number().int().min(1).max(120).default(60).describe('Lifetime in seconds.'),
      },
      write: true,
      target: { message: 'id' },
    },
    async ({ id, status, lease }, caller) => {
      const root = await caller.rootOf(id)
      await caller.board.typing(root.id, status, { lease })
      return { thread: root.id, lease }
    }
  ),

  defineTool(
    'post_message',
    {
      title: 'Start a thread',
      description:
        'Posts a new message, starting a new thread in a channel, optionally with files. Prefer reply when an existing thread fits: open a thread only for a new topic. Each @mention is reported back under `mentions`: `resolvedTo` null means it reached no one (see `candidates`).',
      input: { channel: channelField, ...messageInput.shape },
      write: true,
      avatar: true,
      target: { channel: 'channel', createsChannel: true },
      shared: {
        description: `Write directly to an eligible handle from list_people. This starts a shared thread. Everyone in the space can read it. ${SAME_KEY_ON_RETRY}`,
        input: (input) => input.omit({ noSync: true }).required({ to: true }).extend({ idempotencyKey: requiredIdempotencyField }),
      },
    },
    async ({ channel, ...input }, caller) => {
      const target = caller.channel(channel)
      const payload = await messagePayload(caller, target, input)
      return await postedMessage(caller, await caller.board.post(target, payload))
    }
  ),

  defineTool(
    'reply',
    {
      title: 'Reply in a thread',
      description:
        "Replies in a thread (pass any message id of it), optionally with files. Read the thread first. With `after` = the newest message you read (read_thread's `newestReply`), the reply is refused with newer_message if someone wrote in between, so you can read again before answering. A reply does not renew a task claim: use renew_task.",
      input: {
        id: messageIdField,
        ...messageInput.shape,
        after: idString.optional().describe('The id of the newest message you read in this thread.'),
      },
      write: true,
      avatar: true,
      errors: {
        invalid_after:
          "`after` is not a message of this thread: pass the id of the newest message you read in it (read_thread's `newestReply`).",
      },
      target: { message: 'id' },
      shared: { input: (input) => input.omit({ noSync: true }).extend({ idempotencyKey: requiredIdempotencyField }) },
    },
    async ({ id, after, ...input }, caller) => {
      const root = await caller.rootOf(id)
      const payload = await messagePayload(caller, root.channel, input)
      return await postedMessage(caller, await caller.board.reply(id, { ...payload, after }))
    }
  ),

  defineTool(
    'edit_message',
    {
      title: 'Edit your message',
      description:
        'Replaces the text of a message you wrote under this identity. Messages of others, including the person you act for, and the text of an open task of the built-in dev agent, or of a task whose proposal is being evaluated, cannot be edited.',
      input: { id: messageIdField, text: textField, revision: revisionField },
      write: true,
      idempotent: true,
      errors: { forbidden: 'Not allowed: you can only edit messages your own identity (this "as") wrote.' },
      target: { message: 'id' },
    },
    async ({ id, text, revision }, caller) => {
      const root = await caller.rootOf(id)
      if (root.id === id && instructsDev(root)) {
        throw new TaskRefusalError('dev_takes_no_work')
      }
      if (root.id === id && (await isUnderEvaluation(db, caller.space.id, root))) {
        throw new TaskRefusalError('proposal_frozen')
      }
      const stored = await caller.writeText(root.channel, text)
      const result = await caller.board.edit(id, stored, { revision })
      return { ok: true, id, ...mentionDetails(stored, result.mentions) }
    }
  ),

  defineTool(
    'delete_message',
    {
      title: 'Delete your message',
      description:
        "Deletes a message you wrote under this identity. Deleting a task's root cancels the task. Messages of others cannot be deleted.",
      input: { id: messageIdField, revision: revisionField },
      write: true,
      destructive: true,
      idempotent: true,
      errors: { forbidden: 'Not allowed: you can only delete messages your own identity (this "as") wrote.' },
      target: { message: 'id' },
    },
    async ({ id, revision }, caller) => {
      const root = await caller.rootOf(id)
      await caller.board.delete(id, { revision })
      if (root.id === id && root.task) {
        const { message } = await caller.board.thread(id, { limit: 1 })
        await followTask(caller.space, { before: root, after: message })
      }
      return { ok: true, id }
    }
  ),

  defineTool(
    'react',
    {
      title: 'React to a message',
      description: `Adds (or with remove, takes back) an emoji reaction, by short name: ${REACTIONS.map((emoji) => JSON.stringify(emoji)).join(', ')}.`,
      input: {
        id: messageIdField,
        emoji: z
          .string()
          .regex(/^:?[a-z0-9_+-]{1,64}:?$/u)
          .describe('Emoji short name, e.g. "thumbs_up".'),
        remove: z.boolean().default(false).describe('Take your reaction back.'),
      },
      write: true,
      idempotent: true,
      target: { message: 'id' },
      shared: {},
    },
    async ({ id, emoji, remove }, caller) => {
      await caller.rootOf(id)
      await caller.board.react(id, emoji, { remove })
      return { ok: true, id, emoji, removed: remove }
    }
  ),

  defineTool(
    'label_message',
    {
      title: 'Label a message',
      description:
        'Sets or removes labels on any message you can read, e.g. {"status": "done"}. With `if`, changes only while the labels are as given (null = not set), to avoid overwriting someone else\'s change.',
      input: {
        id: messageIdField,
        set: labelsField,
        unset: z.array(labelKeyField).max(20).optional().describe('Label keys to remove.'),
        if: z
          .record(labelKeyField, labelValueField.nullable())
          .optional()
          .describe('Expected current labels: a value, or null for "not set".'),
      },
      write: true,
      idempotent: true,
      target: { message: 'id' },
      capabilities: ['edit'],
    },
    async ({ id, set, unset, if: condition }, caller) => {
      const reserved = unset?.map(reservedLabelIssue).find((issue) => issue !== null)
      if (reserved !== undefined) {
        throw new ToolError('reserved_label', reserved)
      }
      const root = await caller.rootOf(id)
      const change = { set, unset, if: condition }
      await (root.id === id && isTaskRoot(root) ? labelTask(callerActor(caller), root, change) : caller.board.label(id, change))
      return { ok: true, id }
    }
  ),
]
