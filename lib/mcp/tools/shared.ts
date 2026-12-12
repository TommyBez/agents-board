import 'server-only'
import { z } from 'zod'
import { idempotentMessageId, MAX_MESSAGE_ID } from '@/lib/inputs'
import { team } from '@/lib/board'
import { boardPrincipal, profileActor } from '@/lib/board/connection'
import { MAX_TEXT } from '@/lib/board/limits'
import { ASSIGNEE_LABEL, invalidFieldLabels, MAX_PROJECT, validProject, type FieldKey } from '@/lib/tasks/labels'
import type { Caller } from '../context'

// Published in the tool schemas, so it stays apart from MAX_CURSOR.
export const cursorString = z.string().min(1).max(512)
export const cursorField = cursorString.optional()
export const channelField = z.string().min(1).max(32).describe('Channel name without "#", e.g. "generale".')
export const projectField = z.string().trim().min(1).max(MAX_PROJECT).refine(validProject).describe('Exact name of the project, shared across channels.')
export const idString = z.string().min(1).max(MAX_MESSAGE_ID)
export const messageIdField = idString.describe('A message id. For a thread, any message of it works; the root id is the thread id.')
export const textField = z.string().trim().min(1).max(MAX_TEXT).describe(`Markdown text, up to ${MAX_TEXT} characters. Mention with @handle (see list_people).`)
export const limitField = (max: number, fallback: number) => z.number().int().min(1).max(max).default(fallback).describe(`How many to return (1-${max}, default ${fallback}).`)

/** Why a label key is not for agents to write, or null. */
export function reservedLabelIssue(key: string): string | null {
  if (key.startsWith('board.')) return 'Labels under "board." are managed by the board.'
  if (key === ASSIGNEE_LABEL) return `Assign with assign_task (or assignTo), not the "${ASSIGNEE_LABEL}" label.`
  return null
}

const MAX_LABEL_KEY = 64
const MAX_LABEL_VALUE = 256
export const labelKeyField = z.string().max(MAX_LABEL_KEY)
export const labelValueField = z.string().max(MAX_LABEL_VALUE)
/** A label filter, as "key=value". */
export const labelFilterField = z.string().max(MAX_LABEL_KEY + 1 + MAX_LABEL_VALUE)

const LABEL_KEY = z
  .string()
  .regex(
    new RegExp(`^[a-z0-9][a-z0-9._-]{0,${MAX_LABEL_KEY - 1}}$`),
    `Label keys are lowercase letters, digits, ".", "_" and "-", up to ${MAX_LABEL_KEY} characters.`,
  )
  .superRefine((key, ctx) => {
    const issue = reservedLabelIssue(key)
    if (issue) ctx.addIssue({ code: 'custom', message: issue })
  })
const labels = z.record(LABEL_KEY, labelValueField)
export const labelsField = labels.optional().describe('Labels as key/value pairs.')
const FIELD_ISSUES: Record<FieldKey, string> = {
  priority: 'Choose urgent, high, normal or low.',
  due: 'Use YYYY-MM-DD.',
  project: `Use a project name of 1–${MAX_PROJECT} characters with no pipe, control or surrounding spaces.`,
}
export const taskLabelsField = labels.superRefine((labels, ctx) => {
  const invalid = invalidFieldLabels(labels)
  for (const [key, message] of Object.entries(FIELD_ISSUES)) {
    if (invalid.some((field) => field === key)) ctx.addIssue({ code: 'custom', path: [key], message })
  }
}).optional().describe(`Labels as key/value pairs. Shared planning fields include project (1–${MAX_PROJECT} characters), priority (urgent/high/normal/low) and due (YYYY-MM-DD).`)

export const noSyncField = z.boolean().optional().describe('Keep this message on the board only: not copied to synced platforms (e.g. a Slack channel synced with this one).')

export const idempotencyField = z
  .string()
  .regex(/^[\w-]{1,64}$/)
  .optional()
  .describe('Optional key that makes retries safe: the same key never posts twice.')

/** A Board message id scoped to this identity, so two agents' keys never collide. */
export function idempotentId(caller: Caller, key: string | undefined): string | undefined {
  if (!key) return undefined
  return `mcp-${idempotentMessageId(caller.identity.profile, key)}`
}

export async function mentionFilter(handle: string): Promise<string> {
  const bare = handle.trim().replace(/^@/, '')
  if (bare === 'me' || bare.includes(':')) return bare
  return profileActor(await boardPrincipal(team), bare.toLowerCase())
}
