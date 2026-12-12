import 'server-only'
import { BoardError, createTasksInChunks, type MessageView, type TaskInBatch, type TasksInChunksError } from '@vercel/board'
import { asBoardError } from '@/lib/board/errors'
import { currentTask, taskAssignee } from '@/lib/tasks/policy'
import type { Caller } from '../context'
import { notFound, toFailure, ToolError } from '../errors'

function isChunkError(error: unknown): error is TasksInChunksError {
  return error instanceof Error && error.name === 'TasksInChunksError' && 'created' in error && Array.isArray(error.created)
}

// Positions and keys are stable even when Board has to write parents before
// their children. Returning the small receipt also leaves room for 100 steps.
function receipts(created: (MessageView | undefined)[], plan: TaskInBatch[]) {
  return created.map((message, index) => {
    const key = plan[index].key
    if (!message) return { index, key, id: null }
    const root = currentTask(message)
    return { index, key, id: root.id, state: root.task?.state, assignee: taskAssignee(root) }
  })
}

export async function writeResumablePlan(caller: Caller, target: string, plan: TaskInBatch[], id: string) {
  async function checkAccess() {
    await caller.revalidate()
    if (!(await caller.canReadNow(target))) throw notFound('Channel')
  }
  // Delegate ordering, adaptive chunk sizes and replay entirely to Board.
  // Refresh Bacheca membership and OAuth consent at each write boundary.
  const writer = {
    tasks: {
      async createMany(channel: string, batch: TaskInBatch[], options?: { id?: string }) {
        await checkAccess()
        try {
          return await caller.board.tasks.createMany(channel, batch, options)
        } catch (error) {
          // The SDK recognizes retryable errors by instanceof. Next can load
          // the client and the chunk helper from different module graphs.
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
    if (!isChunkError(error)) throw error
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
