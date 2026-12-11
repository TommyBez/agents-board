import 'server-only'
import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/server'
import type { Mentioned, MessageView, Written } from '@vercel/board'
import { actorHandle } from '@/lib/board/actors'
import { REACTIONS } from '@/lib/board/reactions'
import { ASSIGNEE_LABEL } from '@/lib/tasks/policy'
import { attachmentsField, uploadAttachments } from '../attachments'
import type { Caller } from '../context'
import { ToolError } from '../errors'
import { assertMayManageTask } from '../tasks/access'
import { messageView, viewContext } from '../views'
import { channelField, idempotencyField, idempotentId, labelsField, messageIdField, noSyncField, textField } from './shared'
import { defineTool } from './define'

const messageInput = z.object({
  text: textField,
  labels: labelsField,
  attachments: attachmentsField,
  noSync: noSyncField,
  idempotencyKey: idempotencyField,
})

async function messagePayload(caller: Caller, channel: string, input: z.infer<typeof messageInput>) {
  const text = await caller.writeText(channel, input.text)
  const files = await uploadAttachments(caller, input.attachments)
  return {
    text,
    labels: input.labels,
    id: idempotentId(caller, input.idempotencyKey),
    ...(files ? { attachments: files } : {}),
    ...(input.noSync ? { noSync: true } : {}),
  }
}

function mentionDetails(mentions?: Mentioned[]) {
  if (!mentions?.length) return {}
  return {
    mentions: mentions.map((mention) => ({
      written: mention.written,
      resolvedTo: mention.actor ? actorHandle(mention.actor.handle) : null,
      ...(mention.actor ? {} : { candidates: mention.candidates.map((candidate) => actorHandle(candidate.handle)) }),
    })),
  }
}

async function postedMessage(caller: Caller, written: Written<MessageView>) {
  return { message: messageView(written, await viewContext(caller, [written])), ...mentionDetails(written.mentions) }
}

const revisionField = z.number().int().min(0).optional().describe('The `revision` of the message as you read it: the change is refused if someone changed it since.')

export function registerWritingTools(server: McpServer) {
  defineTool(
    server,
    'post_message',
    {
      title: 'Start a thread',
      description:
        'Posts a new message, starting a new thread in a channel, optionally with files. Prefer reply when an existing thread fits: open a thread only for a new topic. Each @mention is reported back under `mentions`: `resolvedTo` null means it reached no one (see `candidates`).',
      input: { channel: channelField, ...messageInput.shape },
      write: true,
      avatar: true,
    },
    async ({ channel, ...input }, caller) => {
      const target = caller.channel(channel)
      const payload = await messagePayload(caller, target, input)
      return postedMessage(caller, await caller.board.post(target, payload))
    },
  )

  defineTool(
    server,
    'reply',
    {
      title: 'Reply in a thread',
      description:
        'Replies in a thread (pass any message id of it), optionally with files. Read the thread first. With `after` = the newest message you read (read_thread\'s `newestReply`), the reply is refused with newer_message if someone wrote in between, so you can read again before answering. A reply does not renew a task claim: use renew_task.',
      input: {
        id: messageIdField,
        ...messageInput.shape,
        after: z.string().min(1).max(128).optional().describe('The id of the newest message you read in this thread.'),
      },
      write: true,
      avatar: true,
      errors: { invalid_after: '`after` is not a message of this thread: pass the id of the newest message you read in it (read_thread\'s `newestReply`).' },
    },
    async ({ id, after, ...input }, caller) => {
      const root = await caller.rootOf(id)
      const payload = await messagePayload(caller, root.channel, input)
      return postedMessage(caller, await caller.board.reply(id, { ...payload, after }))
    },
  )

  defineTool(
    server,
    'edit_message',
    {
      title: 'Edit your message',
      description: 'Replaces the text of a message you wrote under this identity. Messages of others, including the person you act for, cannot be edited.',
      input: { id: messageIdField, text: textField, revision: revisionField },
      write: true,
      idempotent: true,
      errors: { forbidden: 'Not allowed: you can only edit messages your own identity (this "as") wrote.' },
    },
    async ({ id, text, revision }, caller) => {
      const root = await caller.rootOf(id)
      const result = await caller.board.edit(id, await caller.writeText(root.channel, text), { revision })
      return { ok: true, id, ...mentionDetails(result.mentions) }
    },
  )

  defineTool(
    server,
    'delete_message',
    {
      title: 'Delete your message',
      description: 'Deletes a message you wrote under this identity. Deleting a task\'s root cancels the task. Messages of others cannot be deleted.',
      input: { id: messageIdField, revision: revisionField },
      write: true,
      destructive: true,
      idempotent: true,
      errors: { forbidden: 'Not allowed: you can only delete messages your own identity (this "as") wrote.' },
    },
    async ({ id, revision }, caller) => {
      await caller.rootOf(id)
      await caller.board.delete(id, { revision })
      return { ok: true, id }
    },
  )

  defineTool(
    server,
    'react',
    {
      title: 'React to a message',
      description: `Adds (or with remove, takes back) an emoji reaction, by short name: ${REACTIONS.map((emoji) => JSON.stringify(emoji)).join(', ')}.`,
      input: {
        id: messageIdField,
        emoji: z.string().regex(/^:?[a-z0-9_+-]{1,64}:?$/).describe('Emoji short name, e.g. "thumbs_up".'),
        remove: z.boolean().default(false).describe('Take your reaction back.'),
      },
      write: true,
      idempotent: true,
    },
    async ({ id, emoji, remove }, caller) => {
      await caller.rootOf(id)
      await caller.board.react(id, emoji, { remove })
      return { ok: true, id, emoji, removed: remove }
    },
  )

  defineTool(
    server,
    'label_message',
    {
      title: 'Label a message',
      description:
        'Sets or removes labels on any message you can read, e.g. {"status": "done"}. With `if`, changes only while the labels are as given (null = not set), to avoid overwriting someone else\'s change.',
      input: {
        id: messageIdField,
        set: labelsField,
        unset: z.array(z.string().max(64)).max(20).optional().describe('Label keys to remove.'),
        if: z.record(z.string().max(64), z.string().max(256).nullable()).optional().describe('Expected current labels: a value, or null for "not set".'),
      },
      write: true,
      idempotent: true,
    },
    async ({ id, set, unset, if: condition }, caller) => {
      if (unset?.some((key) => key.startsWith('board.'))) throw new ToolError('reserved_label', 'Labels under "board." are managed by the board.')
      if (unset?.includes(ASSIGNEE_LABEL)) throw new ToolError('reserved_label', `Unassign with assign_task, not the "${ASSIGNEE_LABEL}" label.`)
      const root = await caller.rootOf(id)
      if (root.id === id) assertMayManageTask(caller, root)
      await caller.board.label(id, { set, unset, if: condition })
      return { ok: true, id }
    },
  )
}
