import type { TaskRefusal, TaskRefusalCode } from '@/lib/tasks/outcomes'

const DEV_TASK = 'dev_task'
const SAME_CHANNEL = (id?: string) => `Task ${id} is in another channel: a task can only wait for tasks of its own channel.`

// Each refusal as MCP has always worded it: a public code, and the message. Without a message, the
// code's shared wording in ../errors.ts applies.
const REFUSALS: Record<TaskRefusalCode, { code: string; message?: (subject?: string) => string }> = {
  not_found: { code: 'not_found', message: (id) => `Message "${id}" not found, or not readable by the person you act for.` },
  channel_unavailable: { code: 'not_found', message: () => 'Channel unavailable.' },
  not_a_task: { code: 'not_a_task', message: (id) => `Message ${id} is not a task: create_task can make a thread one.` },
  not_a_root: { code: 'invalid_request', message: () => 'Use the ID of an existing thread root.' },
  already_a_task: { code: 'already_a_task' },
  dev_admin_only: { code: DEV_TASK, message: () => 'This task is assigned to the built-in dev agent: only the administrator can change it.' },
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
    message: () => 'You hold no live claim on this task under this identity: claim it first (with the same "as"), or check its state with read_thread.',
  },
  answer_stale: { code: 'task_changed', message: () => 'Task changed. Read the thread again before answering.' },
  not_blocked: { code: 'task_changed', message: () => 'The task is no longer blocked. Check the existing replies.' },
  owner_unavailable: {
    code: 'owner_unavailable',
    message: () => 'No active human owner in this channel. The task is unchanged. Choose a contact from list_people and use reply.',
  },
}

/** The public code and, unless the shared wording applies, the message. */
export function taskRefusal(refusal: TaskRefusal): { code: string; message?: string } {
  const { code, message } = REFUSALS[refusal.code]
  return { code, message: message?.(refusal.subject) }
}
