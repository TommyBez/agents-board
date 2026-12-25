import 'server-only'
import type { MessageView, ThreadSummaryView } from '@vercel/board'
import { and, eq } from 'drizzle-orm'

import { mapInBatches } from '@/lib/batches'
import { handleOf } from '@/lib/board/actors'
import { orNull } from '@/lib/board/errors'
import { mentionsAsHandles } from '@/lib/board/mention-text'
import { collectPages } from '@/lib/board/pages'
import { db } from '@/lib/db'
import { spaceRead } from '@/lib/db/schema'
import { fieldFilter } from '@/lib/tasks/labels'
import { taskQueuePage } from '@/lib/tasks/queue'
import { taskSnapshot } from '@/lib/tasks/snapshot'
import { isFinished } from '@/lib/tasks/state'

import { actorIn } from './actor'
import type { HumanActor } from './actor'
import { isOpenDecision } from './decision-state'
import { latestDecisions } from './decisions'
import type { Decision } from './decisions'
import { agentMentions, nameDirectory } from './directory'
import { isShared } from './identity'
import type { Space } from './model'
import { isStalled, requestProgress } from './request-state'
import type { RequestProgress } from './request-state'
import type { FeedView, Filter } from './routes'
import { threadRevision } from './thread'
import type { Reader } from './viewer'

const outstanding = async ({ board, shared }: HumanActor, label?: string[]) => {
  const filter = { channel: shared.space.path, label }
  const { items: open } = await collectPages(async (after) => {
    const { tasks, next } = await taskQueuePage(board, { ...filter, after, state: 'open', limit: 100 })
    return { items: tasks, cursor: next }
  })
  const recent = await Promise.all(
    (['completed', 'failed'] as const).map(async (state) => await board.tasks.list({ ...filter, state, latest: true, limit: 50 }))
  )
  return [...open, ...recent.flatMap((page) => page.tasks)]
}

const responsibleHandle = (task: ReturnType<typeof taskSnapshot>, review: Decision | undefined, { state, phase }: RequestProgress) => {
  const settled = !review || review.status === 'superseded' || review.status === 'revision'
  if (!settled && (state === 'blocked' || phase === 'answered')) {
    return review.handle
  }
  return task?.claimedBy ?? task?.assignee ?? null
}

const latestActivity = (written: string, review: Decision | undefined) => {
  const decided = (review?.decidedAt ?? review?.createdAt)?.toISOString() ?? ''
  return decided > written ? decided : written
}

const latestText = (task: ReturnType<typeof taskSnapshot>, last: MessageView | null, mentions: Map<string, string>) => {
  const reply = last && !last.deleted ? mentionsAsHandles(last.text, mentions).slice(0, 120) : ''
  return task?.result ?? task?.reason ?? reply
}

const reviewedThreads = async ({ board }: HumanActor, reviews: Decision[]) => {
  const threads = await mapInBatches(reviews, 8, async ({ taskId }) => await orNull(board.thread(taskId, { limit: 1 })))
  return threads.flatMap((thread) =>
    thread ? [{ message: thread.message, last: thread.replies.at(-1) ?? null, replies: thread.replies.length }] : []
  )
}

export const activity = async (
  actor: HumanActor,
  { before = '', search = '', project = '' }: Partial<FeedView> = {},
  viewer: Reader = actor
) => {
  const { person } = actor
  const { space } = actor.shared
  const { label } = fieldFilter({ project })
  const [{ threads, older }, read, decisions, identities, people] = await Promise.all([
    actor.board.threads({ channel: space.path, limit: 50, before: before || undefined, text: search || undefined, label }),
    db
      .select()
      .from(spaceRead)
      .where(and(eq(spaceRead.organizationId, space.id), eq(spaceRead.userId, person.userId))),
    latestDecisions(space.id),
    actor.identities(),
    actor.people(),
  ])
  const mentions = await agentMentions(identities)
  const named = nameDirectory(people, identities)
  const reviews = new Map(decisions.map((row) => [row.taskId, row]))
  const history = new Map(read.map((r) => [r.threadId, r.revision]))
  const rows = new Map<string, ThreadSummaryView>()
  const include = (summaries: ThreadSummaryView[]) => {
    for (const summary of summaries) {
      const { id, deleted, channel } = summary.message
      if (!deleted && channel === space.path && !rows.has(id)) {
        rows.set(id, summary)
      }
    }
  }
  include(threads)
  if (typeof older === 'string' && search === '' && before === '') {
    include(await outstanding(actor, label))
  }
  if (search === '' && before === '' && project === '') {
    const unlisted = decisions.filter((row) => !rows.has(row.taskId) && isOpenDecision(row.status))
    include(await reviewedThreads(actor, unlisted))
  }
  const belongsToViewer = (handle: string | null) =>
    handle !== null && (handle === actor.profile || identities.get(handle)?.userId === person.userId)
  const describe = ({ message, last, replies }: ThreadSummaryView) => {
    const task = taskSnapshot(message)
    const review = reviews.get(message.id)
    const progress = requestProgress(task?.state ?? 'message', review, viewer.person?.userId ?? null)
    const assignee = responsibleHandle(task, review, progress)
    const creator = handleOf(message)
    const newest = last ?? message
    const seen = viewer.person === null || history.get(message.id) === threadRevision(message, last, review)
    return {
      ...progress,
      space,
      id: message.id,
      author: named(creator),
      assignee: assignee === null ? null : named(assignee),
      title: mentionsAsHandles(message.text, mentions).split('\n')[0].slice(0, 200),
      last: latestText(task, last, mentions),
      activity: latestActivity(newest.createdAt, review),
      replies,
      mine: progress.decides || belongsToViewer(assignee) || belongsToViewer(creator),
      project: task?.project ?? '',
      due: task?.due ?? '',
      unread: !seen && (Boolean(task) || handleOf(newest) !== actor.profile),
    }
  }
  return { items: Array.from(rows.values(), describe).toSorted((a, b) => b.activity.localeCompare(a.activity)), older }
}

export type FeedItem = Awaited<ReturnType<typeof activity>>['items'][number]

export const openAssignments = async (actor: HumanActor) => {
  const { items } = await activity(actor)
  return items.filter(({ state }) => state === 'failed' || (state !== 'message' && !isFinished(state)))
}

const SHOWN_IN: Record<Filter, (row: FeedItem) => boolean> = {
  all: () => true,
  decision: (row) => row.decides,
  ready: (row) => row.state === 'ready',
  results: (row) => row.state === 'completed',
  mine: (row) => row.mine,
  projects: (row) => row.project !== '',
}

export const visibleIn = (row: FeedItem, filter: Filter) => SHOWN_IN[filter](row)

const priority = (row: FeedItem) => {
  if (row.decides) {
    return 0
  }
  if (isStalled(row) || row.state === 'failed') {
    return 1
  }
  return row.state === 'completed' ? 3 : 2
}

const needsTheTeam = ({ decides, state, unread }: FeedItem) =>
  decides || ['ready', 'blocked', 'failed'].includes(state) || (unread && ['completed', 'message'].includes(state))

export const teamOverview = async (user: { userId: string; handle: string }, spaces: Space[]) => {
  const active = spaces.filter((s) => isShared(s) && s.status === 'active' && s.side === 'team')
  const rows: FeedItem[] = []
  const missed: string[] = []
  const partial: string[] = []
  await mapInBatches(active, 4, async (space) => {
    try {
      const feed = await activity(await actorIn(user, space))
      if (typeof feed.older === 'string') {
        partial.push(space.name)
      }
      rows.push(...feed.items.filter(needsTheTeam))
    } catch (error) {
      console.error('[t-board] space feed not loaded:', error)
      missed.push(space.name)
    }
  })
  rows.sort((a, b) => priority(a) - priority(b) || b.activity.localeCompare(a.activity))
  return { rows, missed, partial }
}
