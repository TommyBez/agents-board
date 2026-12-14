import 'server-only'
import { BoardError, createTasksInChunks, type MessageView, type TaskInBatch } from '@vercel/board'
import { asBoardError, isTasksInChunksError } from '@/lib/board/errors'
import { taskSnapshot } from '@/lib/tasks/snapshot'
import type { Caller } from '../context'
import { notFound, toFailure, ToolError } from '../errors'

function receipts(created: (MessageView | undefined)[], plan: TaskInBatch[]) {
  return created.map((message, index) => {
    const key = plan[index].key
    if (!message) return { index, key, id: null }
    const task = taskSnapshot(message)
    return { index, key, id: message.id, state: task?.state, assignee: task?.assignee ?? null }
  })
}

export async function writeResumablePlan(caller: Caller, target: string, plan: TaskInBatch[], id: string) {
  async function checkAccess() {
    if (!(await caller.live()).canRead(target)) throw notFound('Channel')
  }
  const writer = {
    tasks: {
      async createMany(channel: string, batch: TaskInBatch[], options?: { id?: string }) {
        await checkAccess()
        try {
          return await caller.board.tasks.createMany(channel, batch, options)
        } catch (error) {
          const failure = asBoardError(error)
          if (failure && !(error instanceof BoardError)) throw new BoardError(failure.code, failure.message, failure.status, failure)
          throw error
        }
      },
    },
  }
  try {
    const created = await createTasksInChunks(writer, target, plan, { id })
    return { complete: true, tasks: receipts(created, plan) }
  } catch (error) {
    if (!isTasksInChunksError(error)) throw error
    if (error.cause instanceof ToolError) throw error.cause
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
