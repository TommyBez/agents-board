import 'server-only'
import type { MessageView, ThreadSummaryView } from '@vercel/board'

import { APP_URL } from '@/lib/app-url'
import { actorNameMap, team } from '@/lib/board'
import { authorOf, handleOf } from '@/lib/board/actors'
import { boardPrincipal, isProfileAuthor } from '@/lib/board/connection'
import { mentionsAsHandles } from '@/lib/board/mention-text'
import { threadPath } from '@/lib/channels/routes'
import { expectedResult } from '@/lib/spaces/expected-result'
import { holdsClaim, taskCapabilities } from '@/lib/tasks/policy'
import type { TaskRoot } from '@/lib/tasks/policy'
import { dependencyOutcomes, dependencyRoots } from '@/lib/tasks/queries'
import { taskSnapshot } from '@/lib/tasks/snapshot'

import type { Caller } from './context'

const PREVIEW_LENGTH = 180

const clip = (text: string | null) => (text === null || text === '' ? undefined : text.slice(0, PREVIEW_LENGTH))

export const nonEmpty = <Value extends object>(value: Value) => (Object.keys(value).length > 0 ? value : undefined)

export const claimInfo = ({ until, epoch }: { until: string; epoch: number }) => {
  const seconds = Math.max(0, Math.round((new Date(until).getTime() - Date.now()) / 1000))
  return { until, epoch, renewWithinSeconds: Math.floor(seconds * 0.6) }
}

export const viewsFor = async (caller: Caller, messages: (MessageView | null | undefined)[]) => {
  const [names, identities, principal, visibleNeeds] = await Promise.all([
    caller.shared ? new Map<string, string>() : actorNameMap(),
    caller.identities(),
    boardPrincipal(team),
    dependencyRoots(messages, caller.access),
  ])

  const textOf = ({ text, deleted }: MessageView) => (deleted ? '' : mentionsAsHandles(text, names))
  const preview = (source: MessageView) => textOf(source).slice(0, PREVIEW_LENGTH)

  const taskOf = (source: MessageView) => {
    const snapshot = taskSnapshot(source)
    if (!snapshot) {
      return null
    }
    const { root, id, channel, ...task } = snapshot
    return { ...task, needs: task.needs.filter((need) => visibleNeeds.has(need)) }
  }

  const message = (source: MessageView) => {
    const handle = handleOf(source)
    const author = authorOf(handle, identities)
    const reactions = Object.entries(source.reactions).map(([emoji, actors]) => [emoji, actors.length] as const)
    return {
      id: source.id,
      thread: source.re ?? source.id,
      channel: source.channel,
      author: { name: handle, ...author, kind: author.kind === 'human' ? 'person' : author.kind, mention: `@${handle}` },
      text: textOf(source),
      createdAt: source.createdAt,
      editedAt: source.editedAt ?? undefined,
      revision: source.revision,
      yours: isProfileAuthor(source.by, principal, caller.profile) ? true : undefined,
      labels: nonEmpty(Object.fromEntries(Object.entries(source.labels).filter(([key]) => !key.startsWith('board.')))),
      reactions: nonEmpty(Object.fromEntries(reactions.filter(([, count]) => count > 0))),
      task: taskOf(source) ?? undefined,
      attachments: nonEmpty(source.attachments.map(({ id, name, type, size }) => ({ id, name, type, size }))),
    }
  }

  const availableActions = (root: TaskRoot) => {
    const can = taskCapabilities(root, caller, identities, principal)
    return caller.tools.filter(({ capabilities }) => capabilities?.some((capability) => can[capability]) === true).map(({ name }) => name)
  }

  const task = (source: MessageView, replies?: number) => {
    const snapshot = taskSnapshot(source)
    const expected = caller.space && expectedResult(source)
    return {
      ...message(source),
      replies,
      expectedResult: expected ? mentionsAsHandles(expected.text, names) : undefined,
      availableActions: snapshot ? availableActions(snapshot.root) : [],
    }
  }

  const compactTasks = (rows: ThreadSummaryView[]) =>
    rows.flatMap((row) => {
      const snapshot = row.message.deleted ? null : taskSnapshot(row.message)
      if (!snapshot) {
        return []
      }
      const { root, needs, claimedBy, claimUntil, blocked, reason, result, ...summary } = snapshot
      return {
        ...summary,
        url: APP_URL + threadPath(summary.channel, summary.id),
        claimedBy: claimedBy ?? undefined,
        title: preview(root),
        replies: row.replies,
        blocked: blocked?.reason.slice(0, PREVIEW_LENGTH),
        reason: clip(reason),
        result: clip(result),
        claim: claimUntil !== null && holdsClaim(caller, root) ? claimInfo({ until: claimUntil, epoch: summary.epoch }) : undefined,
        availableActions: availableActions(root),
      }
    })

  const dependencies = (root: MessageView) => dependencyOutcomes(root, visibleNeeds, names)
  return { preview, message, task, compactTasks, dependencies }
}

export const messageView = async (caller: Caller, source: MessageView) => {
  const views = await viewsFor(caller, [source])
  return views.message(source)
}

export const taskView = async (caller: Caller, root: MessageView) => {
  const views = await viewsFor(caller, [root])
  return views.task(root)
}

export const threadViews = async (caller: Caller, threads: ThreadSummaryView[]) => {
  const { message } = await viewsFor(
    caller,
    threads.flatMap((thread) => [thread.message, thread.last])
  )
  return threads.map(({ message: root, replies, last }) => ({ root: message(root), replies, lastReply: last ? message(last) : null }))
}
