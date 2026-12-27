export type TaskRefusalCode =
  | 'not_found'
  | 'channel_unavailable'
  | 'not_a_task'
  | 'not_a_root'
  | 'already_a_task'
  | 'dev_takes_no_work'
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
  | 'invalid_field'
  | 'fields_changed'
  | 'decision_pending'
  | 'proposal_frozen'
  | 'decision_stale'
  | 'decision_contact_missing'
  | 'decision_contact_outside'
  | 'decision_own_side'
  | 'question_invalid'
  | 'assignment_too_long'

export class TaskRefusalError extends Error {
  readonly code: TaskRefusalCode
  readonly subject?: string

  constructor(code: TaskRefusalCode, subject?: string) {
    super(subject === undefined ? code : `${code}: ${subject}`)
    this.name = 'TaskRefusalError'
    this.code = code
    this.subject = subject
  }
}
