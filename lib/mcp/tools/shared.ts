import 'server-only'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { team } from '@/lib/board'
import { boardPrincipal, profileActor } from '@/lib/board/connection'
import { MAX_TEXT } from '@/lib/board/limits'
import { MAX_PROJECT, PRIORITIES, validDate, validProject } from '@/lib/tasks/fields'
import { ASSIGNEE_LABEL } from '@/lib/tasks/policy'
import type { Caller } from '../context'

export const cursorField = z.string().min(1).max(512).optional()
export const channelField = z.string().min(1).max(32).describe('Channel name without "#", e.g. "generale".')
export const projectField = z.string().trim().min(1).max(MAX_PROJECT).refine(validProject).describe('Exact name of the project, shared across channels.')
export const messageIdField = z.string().min(1).max(128).describe('A message id. For a thread, any message of it works; the root id is the thread id.')
export const textField = z.string().trim().min(1).max(MAX_TEXT).describe(`Markdown text, up to ${MAX_TEXT} characters. Mention with @handle (see list_people).`)
export const limitField = (max: number, fallback: number) => z.number().int().min(1).max(max).default(fallback).describe(`How many to return (1-${max}, default ${fallback}).`)

const LABEL_KEY = z
  .string()
  .regex(/^[a-z0-9][a-z0-9._-]{0,63}$/, 'Label keys are lowercase letters, digits, ".", "_" and "-", up to 64 characters.')
  .refine((key) => !key.startsWith('board.'), 'Labels under "board." are managed by the board.')
  .refine((key) => key !== ASSIGNEE_LABEL, `Assign with assign_task (or assignTo), not the "${ASSIGNEE_LABEL}" label.`)
const labels = z.record(LABEL_KEY, z.string().max(256))
export const labelsField = labels.optional().describe('Labels as key/value pairs.')
export const taskLabelsField = labels.superRefine((labels, ctx) => {
  if (labels.priority !== undefined && !PRIORITIES.some((value) => value === labels.priority)) {
    ctx.addIssue({ code: 'custom', path: ['priority'], message: 'Choose urgent, high, normal or low.' })
  }
  if (labels.due !== undefined && !validDate(labels.due)) ctx.addIssue({ code: 'custom', path: ['due'], message: 'Use YYYY-MM-DD.' })
  if (labels.project !== undefined && (!labels.project.trim() || labels.project !== labels.project.trim() || !validProject(labels.project))) {
    ctx.addIssue({ code: 'custom', path: ['project'], message: 'Use a project name of 1–60 characters with no pipe, control or surrounding spaces.' })
  }
}).optional().describe('Labels as key/value pairs. Shared planning fields include project (1–60 characters), priority (urgent/high/normal/low) and due (YYYY-MM-DD).')

export const noSyncField = z.boolean().optional().describe('Keep this message on the board only: not copied to synced platforms (e.g. a Slack channel synced with this one).')

export const idempotencyField = z
  .string()
  .regex(/^[\w-]{1,64}$/)
  .optional()
  .describe('Optional key that makes retries safe: the same key never posts twice.')

/** A Board message id scoped to this identity, so two agents' keys never collide. */
export function idempotentId(caller: Caller, key: string | undefined): string | undefined {
  if (!key) return undefined
  return `mcp-${createHash('sha256').update(`${caller.identity.profile}\n${key}`).digest('hex').slice(0, 32)}`
}

export async function mentionFilter(handle: string): Promise<string> {
  const bare = handle.trim().replace(/^@/, '')
  if (bare === 'me' || bare.includes(':')) return bare
  return profileActor(await boardPrincipal(team), bare.toLowerCase())
}
