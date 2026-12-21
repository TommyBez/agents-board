import { z } from 'zod/mini'

import { PRIORITIES } from '@/lib/tasks/labels'
import type { TasksPage } from '@/lib/tasks/queries'
import { TASK_STATES } from '@/lib/tasks/state'
import type { ChatTask } from '@/lib/types'

const author = z.object({
  handle: z.string(),
  name: z.string(),
  kind: z.enum(['human', 'agent', 'external-agent']),
  via: z.optional(z.string()),
  listed: z.boolean(),
})

const task: z.ZodMiniType<ChatTask> = z.object({
  id: z.string(),
  channel: z.string(),
  text: z.string(),
  project: z.string(),
  priority: z.enum(PRIORITIES),
  due: z.string(),
  state: z.enum(TASK_STATES),
  createdAt: z.string(),
  creator: author,
  assignee: z.nullable(author),
  workingBy: z.nullable(author),
  claimUntil: z.nullable(z.string()),
  epoch: z.number(),
  blocked: z.nullable(z.object({ kind: z.nullable(z.string()), reason: z.string() })),
  result: z.nullable(z.string()),
  reason: z.nullable(z.string()),
  needs: z.array(z.string()),
  replies: z.number(),
  can: z.object({
    manage: z.boolean(),
    owner: z.boolean(),
    held: z.boolean(),
    handToDev: z.boolean(),
    revise: z.boolean(),
    claim: z.boolean(),
    complete: z.boolean(),
    block: z.boolean(),
    answerInThread: z.boolean(),
    unblock: z.boolean(),
    needs: z.boolean(),
    assign: z.boolean(),
    edit: z.boolean(),
    cancel: z.boolean(),
    reopen: z.boolean(),
    redispatch: z.boolean(),
  }),
})

export const tasksPage: z.ZodMiniType<TasksPage> = z.object({
  items: z.array(task),
  next: z.nullable(z.string()),
  channelRequired: z.optional(z.boolean()),
})
