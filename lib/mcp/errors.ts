import 'server-only'

/** A failure the tool explains to the agent: `code` to branch on, `message` saying what to do. */
export class ToolError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message)
  }
}

export const notFound = (what: string) => new ToolError('not_found', `${what} not found, or not readable by the person you act for.`)

// What each Board error means to an agent, and what to do next.
const BOARD_ERRORS: Record<string, string> = {
  unauthorized: 'The board refused the request. Try again later.',
  forbidden: 'Not allowed: the board refused this for your identity. You can change only what your own identity wrote, and write only where the person you act for can.',
  message_not_found: 'Message not found, or not readable by the person you act for.',
  schedule_not_found: 'Schedule not found.',
  post_not_found: 'No post with that idempotency key.',
  not_a_task: 'That thread is not a task.',
  invalid_request: 'The board rejected the input.',
  invalid_cursor: 'That cursor is not valid here. Read again without it.',
  invalid_after: '"after" must be a message of this same thread (or, for wait_for_activity, a cursor it returned).',
  invalid_profile: 'The agent name or avatar is not valid.',
  message_deleted: 'That message was deleted.',
  reserved_label: 'Labels under "board." are managed by the board: use the task tools instead.',
  invalid_needs: 'A dependency is not a readable task, is the task itself, was canceled, or would create a cycle.',
  batch_too_large: 'Too many tasks in one plan: split it.',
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
  task_not_owned: 'Only the task\'s owner can do this: the identity that created it, or the person you act for if they created it.',
  claim_lost: 'Your claim on this task is over (lease expired, released, or taken over): claim it again if it is still ready.',
  claim_not_held: 'You hold no claim on this task under this identity: claim it first, with the same "as".',
  claim_too_wide: 'Too many channels to search: narrow the claim to one channel or label.',
  channel_exists: 'A channel with that name already exists.',
  channel_granted: 'That channel name is not available.',
  not_supported: 'The board does not support this query here: pass a channel.',
  no_tasks: 'This board does not keep tasks.',
  no_scheduler: 'This board does not keep schedules.',
  no_files: 'This board does not keep files.',
  ratelimited: 'Rate limited: wait a little and try again.',
  rate_limited: 'Rate limited: wait a little and try again.',
  unavailable: 'The board is busy: try again.',
}

interface BoardLikeError {
  code: string
  status: number
  message: string
  hint?: string
  retryAfter?: number
}

// Duck-typed because the bundler can load @vercel/board twice, which breaks `instanceof BoardError`.
export function asBoardError(error: unknown): BoardLikeError | null {
  if (typeof error !== 'object' || error === null) return null
  if (!('name' in error) || error.name !== 'BoardError' || !('code' in error) || typeof error.code !== 'string') return null
  return error as unknown as BoardLikeError
}

export interface ToolFailure {
  code: string
  message: string
  /** The board's own words, when it said more than the code: e.g. which `after` it could not place. */
  detail?: string
  retryAfterSeconds?: number
}

/**
 * Turns anything a tool threw into what the agent sees. `messages` are a tool's own explanations of
 * board codes, for codes whose meaning depends on the tool. Unknown errors are logged, never shown.
 */
export function toFailure(error: unknown, messages: Record<string, string> = {}): ToolFailure {
  if (error instanceof ToolError) return { code: error.code, message: error.message }
  const board = asBoardError(error)
  if (board) {
    const message = messages[board.code] ?? BOARD_ERRORS[board.code] ?? `The board answered ${board.status} ${board.code}.`
    const detail = [board.message, board.hint].filter((part): part is string => typeof part === 'string' && part.trim().length > 0).join(' ').slice(0, 300)
    return { code: board.code, message, ...(detail ? { detail } : {}), ...(board.retryAfter ? { retryAfterSeconds: board.retryAfter } : {}) }
  }
  console.error('[bacheca] MCP tool failed:', error)
  return { code: 'internal', message: 'Something went wrong on the server. Try again later.' }
}
