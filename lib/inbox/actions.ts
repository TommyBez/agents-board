'use server'

import { refresh } from 'next/cache'
import { z } from 'zod'

import type { ActionResult } from '@/lib/action-result'
import { scopedBoard } from '@/lib/board/scope'
import { rootContaining } from '@/lib/board/threads'
import { channelSchema, messageIdSchema } from '@/lib/inputs'
import { runInSpace } from '@/lib/run-action'

import { changeInbox, markAllRead } from './board'
import { FOLLOW_ACTIONS, INBOX_ACTIONS } from './model'
import type { InboxChange } from './model'

const changeSchema: z.ZodType<InboxChange> = z.union([
  z.strictObject({ action: z.literal('snooze'), id: messageIdSchema, until: z.string() }),
  z.strictObject({ action: z.enum(INBOX_ACTIONS).exclude(['snooze']), id: messageIdSchema }),
  z.strictObject({ action: z.enum(FOLLOW_ACTIONS), channel: channelSchema }),
])

export const updateInbox = async ({ space, ...input }: InboxChange & { space: string }): Promise<ActionResult> =>
  await runInSpace(space, async ({ member, access }) => {
    const parsed = changeSchema.safeParse(input)
    if (!parsed.success) {
      return { ok: false, error: 'Invalid request.' }
    }
    const change = parsed.data
    const ofChannel = 'channel' in change
    const root = ofChannel ? null : await rootContaining(change.id, access)
    const path = ofChannel ? access.named(change.channel)?.path : root?.channel
    if (path === undefined) {
      return { ok: false, error: ofChannel ? 'Channel unavailable.' : 'Conversation not available.' }
    }
    const outcome = await changeInbox(scopedBoard(access, member.handle, false, path), ofChannel ? { ...change, channel: path } : change)
    if (!outcome.ok) {
      return { ok: false, error: 'Choose a future date.' }
    }
    refresh()
    return outcome
  })

export const markAllInboxRead = async ({ space }: { space: string }): Promise<ActionResult> =>
  await runInSpace(space, async (session) => {
    await markAllRead(session)
    refresh()
    return { ok: true }
  })
