import 'server-only'
import { MAX_PROFILE } from '@/lib/agents'
import { asBoardError } from '@/lib/board/errors'
import { MAX_TASK_TEXT } from '@/lib/board/limits'
import { databaseFailure } from '@/lib/db/failure'
import { MentionError } from '@/lib/mentions'
import { RefusalError } from '@/lib/refusals'
import type { RefusalCode } from '@/lib/refusals'
import { MAX_DECISION_TEXT } from '@/lib/spaces/limits'
import { MAX_PROJECT } from '@/lib/tasks/labels'
import type { FieldKey } from '@/lib/tasks/labels'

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

export const notFound = (what: string) => `${what} not found, or not readable by the person you act for.`

export const FIELD_ISSUES: Record<FieldKey, string> = {
  priority: 'Choose urgent, high, normal or low.',
  due: 'Use YYYY-MM-DD.',
  project: `Use a project name of 1–${MAX_PROJECT} characters with no pipe, control or surrounding spaces.`,
}

type Wording = string | ((subject?: string) => string | undefined)

const REFUSALS: Record<RefusalCode, [code: string, wording?: Wording]> = {
  not_found: ['not_found', (id) => notFound(`Message "${id}"`)],
  channel_unavailable: ['not_found', 'Channel unavailable.'],
  not_a_task: ['not_a_task', (id) => `Message ${id} is not a task: create_task can make a thread one.`],
  not_a_root: ['invalid_request', 'Use the ID of an existing thread root.'],
  already_a_task: ['already_a_task'],
  dev_admin_only: ['dev_task', 'This task is assigned to the built-in dev agent: only the administrator can change it.'],
  dev_needs_admin: ['dev_task', 'Dev can only work on tasks created by the administrator.'],
  dev_assigned: ['task_assigned', 'This task is assigned to the built-in dev agent.'],
  task_assigned: ['task_assigned', (assignee) => `This task is assigned to @${assignee}.`],
  claim_assigned: ['task_assigned', 'You cannot claim work assigned to someone else.'],
  assignee_changed: ['assignee_changed', 'This task has a different assignee. Read it again before reassigning.'],
  invalid_assignee: [
    'invalid_assignee',
    (handle) => `No active person or write-enabled external agent with handle "${handle}" in this channel (see list_people).`,
  ],
  task_not_owned: ['task_not_owned'],
  task_claimed: ['task_claimed'],
  task_waiting: ['task_waiting'],
  task_blocked: ['task_blocked'],
  task_finished: ['task_finished'],
  task_not_failed: ['task_not_failed', 'Only failed tasks can be reopened.'],
  invalid_needs: ['invalid_needs'],
  need_is_reply: ['invalid_needs', 'Pass the root id of the task, not a reply.'],
  need_in_other_channel: ['invalid_needs', (id) => `Task ${id} is in another channel: a task can only wait for tasks of its own channel.`],
  duplicate_key: ['invalid_needs', 'Each key must be unique within the plan.'],
  stale_epoch: ['claim_lost', 'This lease is over. Read the thread before doing anything with a newer claim.'],
  claim_not_held: [
    'claim_not_held',
    'You hold no live claim on this task under this identity: claim it first (with the same "as"), or check its state with read_thread.',
  ],
  answer_stale: ['task_changed', 'Task changed. Read the thread again before answering.'],
  not_blocked: ['task_changed', 'The task is no longer blocked. Check the existing replies.'],
  owner_unavailable: [
    'owner_unavailable',
    'No active human owner in this channel. The task is unchanged. Choose a contact from list_people and use reply.',
  ],
  invalid_field: ['invalid_request', (key) => Object.entries(FIELD_ISSUES).find(([field]) => field === key)?.[1]],
  fields_changed: ['task_changed', 'The planning fields changed. Read the task again before editing them.'],
  decision_stale: ['task_changed', 'The task or its decision changed. Read the thread again and check the current decision version.'],
  request_not_held: ['claim_not_held', 'Claim the task first, then ask for the decision.'],
  question_invalid: [
    'invalid_request',
    `State the question in reason and its effect in consequence, each up to ${MAX_DECISION_TEXT} characters.`,
  ],
  assignment_too_long: ['invalid_request', `Shorten text and expectedResult: together they must fit in ${MAX_TASK_TEXT} characters.`],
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
    const [code, wording] = REFUSALS[error.code]
    const message = typeof wording === 'function' ? wording(error.subject) : wording
    return { code, message: message ?? messages[code] ?? MESSAGES[code] }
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
    const detail = [board.message, board.hint]
      .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
      .join(' ')
      .slice(0, 300)
    return {
      code: board.code,
      message: messages[board.code] ?? MESSAGES[board.code] ?? `The board answered ${board.status} ${board.code}.`,
      detail: detail === '' ? undefined : detail,
      retryAfterSeconds: board.retryAfter !== undefined && board.retryAfter > 0 ? board.retryAfter : undefined,
    }
  }
  console.error('[t-board] MCP tool failed:', databaseFailure(error))
  return { code: 'internal', message: 'Something went wrong on the server. Try again later.' }
}
