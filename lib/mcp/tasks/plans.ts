import 'server-only'
import type { MessageView, TaskInBatch } from '@vercel/board'

import { asBoardError, isTasksInChunksError } from '@/lib/board/errors'
import { createResumablePlan } from '@/lib/tasks/creation'
import { taskSnapshot } from '@/lib/tasks/snapshot'

import type { Caller } from '../context'
import { notFound, toFailure, ToolError } from '../errors'
import { callerActor } from './access'

const receipts = (created: (MessageView | undefined)[], plan: TaskInBatch[]) =>
  created.map((message, index) => {
    const { key } = plan[index]
    if (!message) {
      return { index, key, id: null }
    }
    const task = taskSnapshot(message)
    return { index, key, id: message.id, state: task?.state, assignee: task?.assignee ?? null }
  })

export const writeResumablePlan = async (caller: Caller, channel: string, plan: TaskInBatch[], id: string) => {
  const checkAccess = async () => {
    const access = await caller.live()
    if (!access.canRead(channel)) {
      throw notFound('Channel')
    }
  }
  try {
    const created = await createResumablePlan(callerActor(caller), channel, plan, id, checkAccess)
    return { complete: true, tasks: receipts(created, plan) }
  } catch (error) {
    if (!isTasksInChunksError(error)) {
      throw error
    }
    if (error.cause instanceof ToolError) {
      throw error.cause
    }
    await checkAccess()
    const cause = asBoardError(error.cause)
    const failure = cause ? toFailure(cause) : { code: 'unconfirmed', message: 'A write could not be confirmed.' }
    return {
      complete: false,
      tasks: receipts(error.created, plan),
      failure,
      retry: !cause || cause.status === 0 || cause.status === 429 || cause.status >= 500 ? 'repeat_same_request' : 'check_failure',
    }
  }
}
