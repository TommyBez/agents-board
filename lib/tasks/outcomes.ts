/**
 * Why a task command changed nothing. The web app words each code in Italian (lib/action-errors.ts)
 * and MCP in English (lib/mcp/tasks/refusals.ts). Board's own refusals keep Board's error codes.
 */
export type TaskRefusalCode =
  | 'not_found'
  | 'channel_unavailable'
  | 'not_a_task'
  | 'not_a_root'
  | 'already_a_task'
  | 'dev_admin_only'
  | 'dev_needs_admin'
  | 'dev_assigned'
  | 'task_assigned'
  | 'claim_assigned'
  | 'assignee_changed'
  | 'invalid_assignee'
  | 'task_not_owned'
  | 'task_claimed'
  | 'task_waiting'
  | 'task_blocked'
  | 'task_finished'
  | 'task_not_failed'
  | 'invalid_needs'
  | 'need_is_reply'
  | 'need_in_other_channel'
  | 'duplicate_key'
  | 'stale_epoch'
  | 'claim_not_held'
  | 'answer_stale'
  | 'not_blocked'
  | 'owner_unavailable'

export class TaskRefusal extends Error {
  constructor(
    readonly code: TaskRefusalCode,
    /** The message ID, handle or task the refusal is about, for wordings that name it. */
    readonly subject?: string,
  ) {
    super(subject ? `${code}: ${subject}` : code)
    this.name = 'TaskRefusal'
  }
}
