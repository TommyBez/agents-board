import 'server-only'
import { asBoardError } from '@/lib/board/errors'
import { assertTaskAccess, claimToken, claimTask, taskRootOf } from '@/lib/tasks/commands'
import type { TaskRoot } from '@/lib/tasks/permissions'
import { taskQueuePage } from '@/lib/tasks/queue'

import type { Caller } from '../context'
import { ToolError } from '../errors'
import { callerActor, readTaskRoot } from './access'

const LOST_RACES = new Set(['task_claimed', 'task_assigned', 'task_waiting', 'task_blocked', 'task_finished'])

export const claimInfo = (until: string, epoch: number) => {
  const seconds = Math.max(0, Math.round((new Date(until).getTime() - Date.now()) / 1000))
  return { until, epoch, renewWithinSeconds: Math.floor(seconds * 0.6) }
}

const claimLabel = (label: string) => {
  const separator = label.indexOf('=')
  if (separator <= 0 || separator === label.length - 1) {
    throw new ToolError('invalid_request', 'Use a label in the form key=value.')
  }
  return { [label.slice(0, separator)]: label.slice(separator + 1) }
}

export const claimNext = async (caller: Caller, input: { id?: string; channel?: string; label?: string; lease: number }) => {
  const { id, channel, label, lease } = input
  const actor = callerActor(caller)
  const claim = async (root: TaskRoot) => ({ claimed: true as const, claim: await claimTask(actor, root, lease) })
  if (id !== undefined) {
    return await claim(await readTaskRoot(caller, id))
  }
  if (channel === undefined) {
    throw new ToolError('invalid_request', 'Pass a task id or a channel.')
  }
  const path = caller.channel(channel)
  const filter = label === undefined || label === '' ? {} : { labels: [label], match: claimLabel(label) }
  const query = { channel: path, state: 'ready' as const, label: filter.labels, limit: 1 }
  await assertTaskAccess(actor, path)
  if (actor.space.side === 'team') {
    const next = await actor.board.tasks.claim({ channel: path, label: filter.match, lease, token: claimToken(actor) })
    if (next) {
      return { claimed: true as const, claim: next }
    }
  } else {
    const { tasks } = await taskQueuePage(actor.board, query, actor.profile)
    const direct = tasks.at(0)
    if (direct) {
      try {
        return await claim(taskRootOf(direct.message))
      } catch (error) {
        const board = asBoardError(error)
        if (!board || !LOST_RACES.has(board.code)) {
          throw error
        }
        return { claimed: false as const, task: null, reason: 'contention' }
      }
    }
  }
  const { tasks } = await actor.board.tasks.list(query)
  return { claimed: false as const, task: null, reason: tasks.length ? 'none_for_you' : 'queue_empty' }
}
