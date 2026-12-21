import 'server-only'
import { MAX_TASK_TEXT } from '@/lib/board/limits'
import { MAX_DECISION_TEXT } from '@/lib/spaces/limits'
import type { SpaceRefusalCode } from '@/lib/spaces/refusals'
import { FIELD_KEYS, MAX_PROJECT } from '@/lib/tasks/labels'
import type { FieldKey } from '@/lib/tasks/labels'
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

const DEV_TASK = 'dev_task'
const SAME_CHANNEL = (id?: string) => `Task ${id} is in another channel: a task can only wait for tasks of its own channel.`

const REFUSALS: Record<TaskRefusalCode, { code: string; message?: (subject?: string) => string | undefined }> = {
  not_found: { code: 'not_found', message: (id) => `Message "${id}" not found, or not readable by the person you act for.` },
  channel_unavailable: { code: 'not_found', message: () => 'Channel unavailable.' },
  not_a_task: { code: 'not_a_task', message: (id) => `Message ${id} is not a task: create_task can make a thread one.` },
  not_a_root: { code: 'invalid_request', message: () => 'Use the ID of an existing thread root.' },
  already_a_task: { code: 'already_a_task' },
  dev_admin_only: {
    code: DEV_TASK,
    message: () => 'This task is assigned to the built-in dev agent: only the administrator can change it.',
  },
  dev_needs_admin: { code: DEV_TASK, message: () => 'Dev can only work on tasks created by the administrator.' },
  dev_assigned: { code: 'task_assigned', message: () => 'This task is assigned to the built-in dev agent.' },
  task_assigned: { code: 'task_assigned', message: (assignee) => `This task is assigned to @${assignee}.` },
  claim_assigned: { code: 'task_assigned', message: () => 'You cannot claim work assigned to someone else.' },
  assignee_changed: { code: 'assignee_changed', message: () => 'This task has a different assignee. Read it again before reassigning.' },
  invalid_assignee: {
    code: 'invalid_assignee',
    message: (handle) => `No active person or write-enabled external agent with handle "${handle}" in this channel (see list_people).`,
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
    message: () => 'No active human owner in this channel. The task is unchanged. Choose a contact from list_people and use reply.',
  },
  invalid_field: { code: 'invalid_request', message: fieldIssue },
  fields_changed: { code: 'task_changed', message: () => 'The planning fields changed. Read the task again before editing them.' },
}

export const taskRefusal = (refusal: TaskRefusalError): { code: string; message?: string } => {
  const { code, message } = REFUSALS[refusal.code]
  return { code, message: message?.(refusal.subject) }
}

export const SPACE_REFUSALS: Record<SpaceRefusalCode, { code: string; message: string }> = {
  decision_stale: {
    code: 'task_changed',
    message: 'The task or its decision changed. Read the thread again and check the current decision version.',
  },
  claim_not_held: { code: 'claim_not_held', message: 'Claim the task first, then ask for the decision.' },
  question_invalid: {
    code: 'invalid_request',
    message: `State the question in reason and its effect in consequence, each up to ${MAX_DECISION_TEXT} characters.`,
  },
  assignment_too_long: {
    code: 'invalid_request',
    message: `Shorten text and expectedResult: together they must fit in ${MAX_TASK_TEXT} characters.`,
  },
}
