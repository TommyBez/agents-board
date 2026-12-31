import { asBoardError } from './board/errors'
import { MAX_TASK_TEXT } from './board/limits'
import { MentionError } from './mentions'
import { MessageRefusalError } from './messages/refusal'
import { SpaceError } from './spaces/model'
import { MAX_DECISION_TEXT } from './tasks/limits'
import { TaskRefusalError } from './tasks/outcomes'
import type { TaskRefusalCode } from './tasks/outcomes'

const BOARD_ERRORS = {
  invalid_needs: 'Invalid dependency. Check the channel and make sure it does not create a cycle.',
  batch_too_large: 'Plan too large. No task created.',
  duplicate_id: 'This request has already been used. Check before trying again.',
  task_assigned: 'The task is reserved for another person or agent.',
  claim_lost: 'Your claim has expired. Reopen the task to continue.',
  label_conflict: 'Someone changed the task. Reread it before saving.',
  revision_conflict: 'The message was changed. Reread it before saving.',
  not_in_inbox: 'The conversation is no longer in your inbox.',
  already_a_task: 'This conversation is already a task.',
  rate_limited: 'Too many requests. Try again shortly.',
  task_claimed: 'Someone is already working on it.',
  task_waiting: 'This task is still waiting on other tasks.',
  task_finished: 'The task is already closed.',
  task_blocked: 'The task is blocked.',
}

export const STALE_TASK = 'The task has changed. Check who has it and try again.'

export const TASK_REFUSALS: Record<TaskRefusalCode, string> = {
  not_found: 'Task not found.',
  not_a_task: 'Task not found.',
  not_a_root: 'Task not found.',
  channel_unavailable: 'Channel unavailable.',
  already_a_task: BOARD_ERRORS.already_a_task,
  dev_takes_no_work: 'You cannot give work to Dev in this space.',
  dev_assigned: STALE_TASK,
  task_assigned: BOARD_ERRORS.task_assigned,
  claim_assigned: BOARD_ERRORS.task_assigned,
  assignee_changed: 'The assignee has changed. Reopen the task before assigning it.',
  invalid_assignee: 'Assignee unavailable in this channel.',
  task_not_owned: STALE_TASK,
  task_claimed: BOARD_ERRORS.task_claimed,
  task_waiting: BOARD_ERRORS.task_waiting,
  task_blocked: BOARD_ERRORS.task_blocked,
  task_finished: BOARD_ERRORS.task_finished,
  task_not_failed: 'Only failed tasks can be reopened.',
  invalid_needs: BOARD_ERRORS.invalid_needs,
  duplicate_key: 'Two tasks share the same identifier.',
  stale_epoch: STALE_TASK,
  claim_not_held: STALE_TASK,
  answer_stale: STALE_TASK,
  not_blocked: STALE_TASK,
  owner_unavailable: 'No one can answer in this channel. Add the person who created the task or the manager.',
  invalid_field: 'Check the priority, project and due date.',
  fields_changed: BOARD_ERRORS.label_conflict,
  decision_pending:
    'The task is waiting for a formal decision: only the contact can answer. The person who requested it or the manager can withdraw it.',
  proposal_frozen: 'The proposal is under review: the task cannot be changed until it is answered or withdrawn.',
  decision_stale: 'The decision has changed or expired. Reread the task and check the current version.',
  decision_contact_missing: 'This party does not have a contact yet. You can ask a question.',
  decision_contact_outside: 'The contact cannot read this channel. You can ask a question.',
  decision_own_side: 'You cannot ask yourself for a decision.',
  question_invalid: `Enter the question and the consequence, up to ${MAX_DECISION_TEXT} characters each.`,
  assignment_too_long: `Shorten the goal and the expected result. The full task must fit within ${MAX_TASK_TEXT.toLocaleString('en-GB', { useGrouping: 'always' })} characters.`,
}

const isKnownBoardCode = (code: string): code is keyof typeof BOARD_ERRORS => Object.hasOwn(BOARD_ERRORS, code)

export const failureWording = (error: unknown): string | null => {
  if (error instanceof MessageRefusalError || error instanceof SpaceError) {
    return error.message
  }
  if (error instanceof MentionError) {
    return 'Recipient unavailable in this channel.'
  }
  if (error instanceof TaskRefusalError) {
    return TASK_REFUSALS[error.code]
  }
  const board = asBoardError(error)
  return board && isKnownBoardCode(board.code) ? BOARD_ERRORS[board.code] : null
}
