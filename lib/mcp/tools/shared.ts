import 'server-only'
import { z } from 'zod'

import { MAX_HANDLE_INPUT, normalizeHandle } from '@/lib/accounts/handles'
import { team } from '@/lib/board'
import { boardPrincipal, profileActor } from '@/lib/board/connection'
import { MAX_MESSAGE_ID, MAX_TEXT } from '@/lib/board/limits'
import { MAX_CHANNEL } from '@/lib/channels/policy'
import { cursorSchema, idempotentMessageId } from '@/lib/inputs'
import { EXPECTED_LABEL } from '@/lib/tasks/expected-result'
import { ASSIGNEE_LABEL, invalidFieldLabels, MAX_PROJECT, validProject } from '@/lib/tasks/labels'
import { ANSWERER_LABEL } from '@/lib/tasks/stops'

import type { Caller } from '../context'
import { FIELD_ISSUES } from '../tasks/refusals'

export const cursorField = cursorSchema.optional()
export const channelField = z.string().min(1).max(MAX_CHANNEL).describe('Channel name without "#", e.g. "generale".')
export const projectField = z
  .string()
  .trim()
  .min(1)
  .max(MAX_PROJECT)
  .refine(validProject)
  .describe('Exact name of the project, shared across channels.')
export const idString = z.string().min(1).max(MAX_MESSAGE_ID)
export const handleField = z.string().max(MAX_HANDLE_INPUT)
export const messageIdField = idString.describe('A message id. For a thread, any message of it works; the root id is the thread id.')
export const textField = z
  .string()
  .trim()
  .min(1)
  .max(MAX_TEXT)
  .describe(`Markdown text, up to ${MAX_TEXT} characters. Mention with @handle (see list_people).`)
export const limitField = (max: number, fallback: number) =>
  z.number().int().min(1).max(max).default(fallback).describe(`How many to return (1-${max}, default ${fallback}).`)

const RESERVED_LABELS = new Map([
  [ASSIGNEE_LABEL, `Assign with assign_task (or assignTo), not the "${ASSIGNEE_LABEL}" label.`],
  [ANSWERER_LABEL, `The "${ANSWERER_LABEL}" label is managed by block_task.`],
  [EXPECTED_LABEL, `The "${EXPECTED_LABEL}" label is the expected result given when the task was created.`],
])

export const reservedLabelIssue = (key: string): string | null =>
  key.startsWith('board.') ? 'Labels under "board." are managed by the board.' : (RESERVED_LABELS.get(key) ?? null)

const MAX_LABEL_KEY = 64
const MAX_LABEL_VALUE = 256
export const labelKeyField = z.string().max(MAX_LABEL_KEY)
export const labelValueField = z.string().max(MAX_LABEL_VALUE)
export const labelFilterField = z.string().max(MAX_LABEL_KEY + 1 + MAX_LABEL_VALUE)

const LABEL_KEY = z
  .string()
  .regex(
    new RegExp(`^[a-z0-9][a-z0-9._-]{0,${MAX_LABEL_KEY - 1}}$`, 'u'),
    `Label keys are lowercase letters, digits, ".", "_" and "-", up to ${MAX_LABEL_KEY} characters.`
  )
const labels = z.record(LABEL_KEY, labelValueField).superRefine((values, ctx) => {
  for (const key of Object.keys(values)) {
    const message = reservedLabelIssue(key)
    if (message !== null) {
      ctx.addIssue({ code: 'custom', path: [key], message })
    }
  }
})
export const labelsField = labels.optional().describe('Labels as key/value pairs.')
export const taskLabelsField = labels
  .superRefine((values, ctx) => {
    const invalid = invalidFieldLabels(values)
    for (const [key, message] of Object.entries(FIELD_ISSUES)) {
      if (invalid.some((field) => field === key)) {
        ctx.addIssue({ code: 'custom', path: [key], message })
      }
    }
  })
  .optional()
  .describe(
    `Labels as key/value pairs. Shared planning fields include project (1–${MAX_PROJECT} characters), priority (urgent/high/normal/low) and due (YYYY-MM-DD).`
  )

export const noSyncField = z
  .boolean()
  .optional()
  .describe('Keep this message on the board only: not copied to synced platforms (e.g. a Slack channel synced with this one).')

const idempotencyKey = z.string().regex(/^[\w-]{1,64}$/u)
const SAFE_RETRIES = 'makes retries safe: the same key never posts twice.'
export const idempotencyField = idempotencyKey.optional().describe(`Optional key that ${SAFE_RETRIES}`)
export const requiredIdempotencyField = idempotencyKey.describe(`Required key that ${SAFE_RETRIES}`)

export const idempotentId = (caller: Caller, key: string): string => `mcp-${idempotentMessageId(caller.identity.profile, key)}`

export const mentionFilter = async (handle: string): Promise<string> => {
  const bare = handle.trim().replace(/^@/u, '')
  if (bare === 'me' || bare.includes(':')) {
    return bare
  }
  return profileActor(await boardPrincipal(team), normalizeHandle(bare))
}
