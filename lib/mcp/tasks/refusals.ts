import 'server-only'
import { MAX_TASK_TEXT } from '@/lib/board/limits'
import { FIELD_KEYS, MAX_PROJECT } from '@/lib/tasks/labels'
import type { FieldKey } from '@/lib/tasks/labels'
import { MAX_DECISION_TEXT } from '@/lib/tasks/limits'
import type { TaskRefusalError, TaskRefusalCode } from '@/lib/tasks/outcomes'

export const FIELD_ISSUES: Record<FieldKey, string> = {
  priority: 'Choose urgent, high, normal or low.',
  due: 'Use YYYY-MM-DD.',
  project: `Use a project name of 1–${MAX_PROJECT} characters with no pipe, control or surrounding spaces.`,
}

const fieldIssue = (key?: string): string | undefined => {
  const field = FIELD_KEYS.find((known) => known === key)
  return field && FIELD_ISSUES[field]
}

const SAME_CHANNEL = (id?: string) => `Task ${id} is in another channel: a task can only wait for tasks of its own channel.`

const REFUSALS: Record<TaskRefusalCode, { code: string; message?: (subject?: string) => string | undefined }> = {
  not_found: { code: 'not_found', message: (id) => `Message "${id}" not found, or not readable by the person you act for.` },
  channel_unavailable: { code: 'not_found', message: () => 'Channel unavailable.' },
  not_a_task: { code: 'not_a_task', message: (id) => `Message ${id} is not a task: create_task can make a thread one.` },
  not_a_root: { code: 'invalid_request', message: () => 'Use the ID of an existing thread root.' },
  already_a_task: { code: 'already_a_task' },
  dev_takes_no_work: {
    code: 'dev_task',
    message: () =>
      'The built-in dev agent takes work only from people, in T-Board. A connected agent cannot assign, retry or edit its tasks.',
  },
  dev_assigned: {
    code: 'task_assigned',
    message: () => 'This task is assigned to the built-in dev agent. It resumes when a person who may give it work replies in the thread.',
  },
  task_assigned: {
    code: 'task_assigned',
    message: (assignee) =>
      assignee === undefined
        ? 'The client side takes only the tasks assigned to it. A team member can take this one.'
        : `This task is assigned to @${assignee}.`,
  },
  claim_assigned: { code: 'task_assigned', message: () => 'You cannot claim work assigned to someone else.' },
  assignee_changed: { code: 'assignee_changed', message: () => 'This task has a different assignee. Read it again before reassigning.' },
  invalid_assignee: {
    code: 'invalid_assignee',
    message: (handle) =>
      `"${handle}" cannot be assigned work in this channel. Choose someone with acceptsAssignments in list_people: agents assign only to the team side, with write access.`,
  },
  task_not_owned: { code: 'task_not_owned' },
  task_claimed: { code: 'task_claimed' },
  task_waiting: { code: 'task_waiting' },
  task_blocked: { code: 'task_blocked' },
  task_finished: { code: 'task_finished' },
  task_not_failed: { code: 'task_not_failed', message: () => 'Only failed tasks can be reopened.' },
  invalid_needs: { code: 'invalid_needs' },
  need_is_reply: { code: 'invalid_needs', message: () => 'Pass the root id of the task, not a reply.' },
  need_in_other_channel: { code: 'invalid_needs', message: SAME_CHANNEL },
  duplicate_key: { code: 'invalid_needs', message: () => 'Each key must be unique within the plan.' },
  stale_epoch: { code: 'claim_lost', message: () => 'This lease is over. Read the thread before doing anything with a newer claim.' },
  claim_not_held: {
    code: 'claim_not_held',
    message: () =>
      'You hold no live claim on this task under this identity: claim it first (with the same "as"), or check its state with read_thread.',
  },
  answer_stale: { code: 'task_changed', message: () => 'Task changed. Read the thread again before answering.' },
  not_blocked: { code: 'task_changed', message: () => 'The task is no longer blocked. Check the existing replies.' },
  owner_unavailable: {
    code: 'owner_unavailable',
    message: () => 'Neither the creator nor the space manager reads this channel. The task is unchanged.',
  },
  invalid_field: { code: 'invalid_request', message: fieldIssue },
  fields_changed: { code: 'task_changed', message: () => 'The planning fields changed. Read the task again before editing them.' },
  decision_pending: {
    code: 'decision_pending',
    message: () =>
      'This task waits for a formal decision. Only the designated person can answer it, in T-Board. The requester or the space manager can withdraw it with request_decision.',
  },
  proposal_frozen: {
    code: 'proposal_frozen',
    message: () =>
      'The task cannot change while its proposal is being evaluated. Wait for the answer, or withdraw it with request_decision.',
  },
  decision_stale: {
    code: 'task_changed',
    message: () => 'The task or its decision changed. Read the thread again and check the current decision version.',
  },
  decision_contact_missing: {
    code: 'decision_contact_missing',
    message: () => 'That side has no designated person yet. The space manager can appoint one. Use block_task to ask a question instead.',
  },
  decision_contact_outside: {
    code: 'decision_contact_outside',
    message: () =>
      'The designated person does not read this private channel. A team member of the channel can add them. Use block_task to ask a question instead.',
  },
  decision_own_side: { code: 'invalid_request' },
  question_invalid: {
    code: 'invalid_request',
    message: () => `Give question and consequence, each up to ${MAX_DECISION_TEXT} characters.`,
  },
  assignment_too_long: {
    code: 'invalid_request',
    message: () => `Shorten text and expectedResult: together they must fit in ${MAX_TASK_TEXT} characters.`,
  },
}

export const taskRefusal = (refusal: TaskRefusalError): { code: string; message?: string } => {
  const { code, message } = REFUSALS[refusal.code]
  return { code, message: message?.(refusal.subject) }
}
