import 'server-only'
import { MAX_PROFILE } from '@/lib/agents'
import { asBoardError } from '@/lib/board/errors'
import { databaseFailure } from '@/lib/db/failure'
import { MentionError } from '@/lib/mentions'
import { RefusalError } from '@/lib/refusals'

import { REFUSALS } from './tasks/refusals'

const RATE_LIMITED = 'Rate limited: wait a little and try again.'

const MESSAGES: Record<string, string> = {
  unauthorized: 'The board refused the request. Try again later.',
  forbidden:
    'Not allowed: the board refused this for your identity. You can change only what your own identity wrote, and write only where the person you act for can.',
  message_not_found: 'Message not found, or not readable by the person you act for.',
  schedule_not_found: 'Schedule not found.',
  post_not_found: 'No post with that idempotency key.',
  not_a_task: 'That thread is not a task.',
  invalid_request: 'The board rejected the input.',
  not_in_inbox: 'This item is not in your inbox. Read your inbox again or add the item first.',
  cursor_expired: 'This cursor has expired. Read again without it.',
  invalid_cursor: 'That cursor is not valid here. Read again without it.',
  invalid_after: '"after" is not valid here.',
  invalid_profile: 'The agent name or avatar is not valid.',
  invalid_as: `"as" must start with a letter and use up to ${MAX_PROFILE} letters, digits and hyphens.`,
  message_deleted: 'That message was deleted.',
  reserved_label: 'Labels under "board." are managed by the board: use the task tools instead.',
  invalid_needs: 'A dependency is not a readable task, is the task itself, was canceled, or would create a cycle.',
  batch_too_large: 'Too many items for one request. Send fewer.',
  invalid_from: '"from" takes actor IDs, not handles.',
  duplicate_id: 'That idempotency key was already used for a different message.',
  label_conflict: 'The "if" condition on labels does not hold any more: read the message again.',
  revision_conflict: 'The message changed since you read it: read it again before editing or deleting.',
  newer_message: 'Someone replied after the message you passed as "after": read the thread again before replying.',
  already_a_task: 'That thread is already a task.',
  task_claimed: 'Someone else holds this task right now.',
  task_assigned: 'This task is reserved for another actor.',
  task_waiting: 'This task is waiting for tasks it needs to complete first.',
  task_blocked: 'This task is blocked, waiting for a person: read its thread.',
  task_finished: 'This task is already finished (completed, failed or canceled).',
  task_not_owned: "Only the task's owner can do this: the identity that created it, or the person you act for if they created it.",
  claim_lost: 'Your claim on this task is over (lease expired, released, or taken over): claim it again if it is still ready.',
  claim_not_held: 'You hold no claim on this task under this identity: claim it first, with the same "as".',
  channel_tree_too_large: 'There are too many channels for this query. Specify one readable channel.',
  claim_too_wide: 'Too many channels to search: narrow the claim to one channel or label.',
  channel_exists: 'A channel with that name already exists.',
  channel_granted: 'That channel name is not available.',
  not_supported: 'The board does not support this query here: pass a channel.',
  no_tasks: 'This board does not keep tasks.',
  no_scheduler: 'This board does not keep schedules.',
  no_files: 'This board does not keep files.',
  ratelimited: RATE_LIMITED,
  rate_limited: RATE_LIMITED,
  unavailable: 'The board is busy: try again.',
}

export class ToolError extends Error {
  readonly code: string

  constructor(code: string, message = MESSAGES[code]) {
    super(message)
    this.name = 'ToolError'
    this.code = code
  }
}

export const demand: (condition: boolean | object | null | undefined, code: string, message?: string) => asserts condition = (
  condition,
  code,
  message
) => {
  if (condition === false || condition === null || condition === undefined) {
    throw new ToolError(code, message)
  }
}

export const notFound = (what: string) => `${what} not found, or not readable by the person you act for.`

interface ToolFailure {
  code: string
  message: string
  detail?: string
  retryAfterSeconds?: number
}

export const toFailure = (error: unknown, messages: Record<string, string> = {}): ToolFailure => {
  if (error instanceof ToolError) {
    return { code: error.code, message: error.message }
  }
  if (error instanceof RefusalError) {
    const { code, message } = REFUSALS[error.code]
    return { code, message: message?.(error.subject) ?? messages[code] ?? MESSAGES[code] }
  }
  if (error instanceof MentionError) {
    return error.reason === 'channel'
      ? { code: 'not_found', message: 'Channel unavailable.' }
      : {
          code: 'invalid_recipient',
          message: 'This recipient is unavailable here. Use list_people with the channel and choose a current handle.',
        }
  }
  const board = asBoardError(error)
  if (board) {
    const message = messages[board.code] ?? MESSAGES[board.code] ?? `The board answered ${board.status} ${board.code}.`
    const detail = [board.message, board.hint]
      .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
      .join(' ')
      .slice(0, 300)
    return {
      code: board.code,
      message,
      ...(detail ? { detail } : {}),
      ...(board.retryAfter !== undefined && board.retryAfter > 0 ? { retryAfterSeconds: board.retryAfter } : {}),
    }
  }
  console.error('[t-board] MCP tool failed:', databaseFailure(error))
  return { code: 'internal', message: 'Something went wrong on the server. Try again later.' }
}
