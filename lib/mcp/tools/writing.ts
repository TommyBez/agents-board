import 'server-only'
import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/server'
import { team } from '@/lib/board'
import { canManageDevTask, isDevTask } from '@/lib/dev-agent/authority'
import { ASSIGNEE_LABEL } from '@/lib/tasks'
import { attachmentsField, uploadAttachments } from '../attachments'
import { ToolError } from '../errors'
import { messageView } from '../views'
import { channelField, exactMentionText, idempotencyField, idempotentId, labelsField, mentionsView, messageIdField, noSyncField, textField, viewContext } from './shared'
import { defineTool } from './define'

const revisionField = z.number().int().min(0).optional().describe('The `revision` of the message as you read it: the change is refused if someone changed it since.')

export function registerWritingTools(server: McpServer) {
  defineTool(
    server,
    'post_message',
    {
      title: 'Start a thread',
      description:
        'Posts a new message, starting a new thread in a channel, optionally with files. Prefer reply when an existing thread fits: open a thread only for a new topic. Each @mention is reported back under `mentions`: `resolvedTo` null means it reached no one (see `candidates`).',
      input: { channel: channelField, text: textField, labels: labelsField, attachments: attachmentsField, noSync: noSyncField, idempotencyKey: idempotencyField },
      write: true,
      avatar: true,
    },
    async ({ channel, text, labels, attachments, noSync, idempotencyKey }, caller) => {
      const target = caller.channel(channel)
      const files = await uploadAttachments(caller, attachments)
      const written = await caller.board.post(target, { text: await exactMentionText(caller, target, text), labels, id: idempotentId(caller, idempotencyKey), ...(files ? { attachments: files } : {}), ...(noSync ? { noSync } : {}) })
      const context = await viewContext(caller, [written])
      return { message: messageView(written, context), ...(mentionsView(written.mentions) ? { mentions: mentionsView(written.mentions) } : {}) }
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
        text: textField,
        after: z.string().min(1).max(128).optional().describe('The id of the newest message you read in this thread.'),
        labels: labelsField,
        attachments: attachmentsField,
        noSync: noSyncField,
        idempotencyKey: idempotencyField,
      },
      write: true,
      avatar: true,
      errors: { invalid_after: '`after` is not a message of this thread: pass the id of the newest message you read in it (read_thread\'s `newestReply`).' },
    },
    async ({ id, text, after, labels, attachments, noSync, idempotencyKey }, caller) => {
      const channel = await caller.channelOf(id)
      const files = await uploadAttachments(caller, attachments)
      const written = await caller.board.reply(id, { text: await exactMentionText(caller, channel, text), after, labels, id: idempotentId(caller, idempotencyKey), ...(files ? { attachments: files } : {}), ...(noSync ? { noSync } : {}) })
      const context = await viewContext(caller, [written])
      return { message: messageView(written, context), ...(mentionsView(written.mentions) ? { mentions: mentionsView(written.mentions) } : {}) }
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
      const channel = await caller.channelOf(id)
      // The board holds a profile to its own messages: someone else's answers 403 forbidden.
      const result = await caller.board.edit(id, await exactMentionText(caller, channel, text), { revision })
      return { ok: true, id, ...(mentionsView(result.mentions) ? { mentions: mentionsView(result.mentions) } : {}) }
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
      await caller.channelOf(id)
      await caller.board.delete(id, { revision })
      return { ok: true, id }
    },
  )

  defineTool(
    server,
    'react',
    {
      title: 'React to a message',
      description: 'Adds (or with remove, takes back) an emoji reaction, by short name: "thumbs_up", "eyes", "white_check_mark", "rocket", "heart", "thinking_face".',
      input: {
        id: messageIdField,
        emoji: z.string().regex(/^:?[a-z0-9_+-]{1,64}:?$/).describe('Emoji short name, e.g. "thumbs_up".'),
        remove: z.boolean().default(false).describe('Take your reaction back.'),
      },
      write: true,
      idempotent: true,
    },
    async ({ id, emoji, remove }, caller) => {
      await caller.channelOf(id)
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
      await caller.channelOf(id)
      const { message } = await team.thread(id, { limit: 1 })
      if (message.id === id && isDevTask(message) && !canManageDevTask(caller.member)) {
        throw new ToolError('dev_task', 'This task is assigned to the built-in dev agent: only the administrator can change it.')
      }
      await caller.board.label(id, { set, unset, if: condition })
      return { ok: true, id }
    },
  )
}
