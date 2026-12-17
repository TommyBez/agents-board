import 'server-only'
import type { ThreadSummaryView } from '@vercel/board'
import { and, eq } from 'drizzle-orm'
import { handleOf } from '@/lib/board/actors'
import { asBoardError } from '@/lib/board/errors'
import { mentionsAsHandles } from '@/lib/board/mention-text'
import { pages } from '@/lib/board/pages'
import { db } from '@/lib/db'
import { spaceRead } from '@/lib/db/schema'
import { fieldFilter } from '@/lib/tasks/labels'
import { taskQueuePage } from '@/lib/tasks/queue'
import { taskSnapshot } from '@/lib/tasks/snapshot'
import { isFinished } from '@/lib/tasks/state'
import type { NamedActor } from '@/lib/types'
import { actorIn, type HumanActor } from './actor'
import { isOpenDecision } from './decision-state'
import { latestDecisions } from './decisions'
import { agentMentions, nameDirectory } from './directory'
import { isShared } from './identity'
import type { Space } from './model'
import { isStalled, requestProgress, type RequestProgress } from './request-state'
import type { FeedView, Filter } from './routes'
import { threadRevision } from './thread'
import type { Reader } from './viewer'

export interface FeedItem extends RequestProgress {
  id: string
  title: string
  last: string
  activity: string
  author: NamedActor
  assignee: NamedActor | null
  replies: number
  mine: boolean
  project: string
  due: string
  unread: boolean
  space: Space
}

async function outstanding(actor: HumanActor, label?: string[]) {
  const { board } = actor
  const { space } = actor.shared
  const filter = { channel: space.path, label }
  const open = pages(async (after) => {
    const { tasks, next } = await taskQueuePage(board, { ...filter, after, state: 'open', limit: 100 })
    return { items: tasks, cursor: next }
  })
  const tasks: ThreadSummaryView[] = []
  for await (const batch of open) tasks.push(...batch)
  const recent = await Promise.all(
    (['completed', 'failed'] as const).map((state) => board.tasks.list({ ...filter, state, latest: true, limit: 50 })),
  )
  return [...tasks, ...recent.flatMap((page) => page.tasks)]
}

export async function activity(actor: HumanActor, { before, search, project }: Partial<FeedView> = {}, viewer: Reader = actor) {
  const { person } = actor
  const { space } = actor.shared
  const { label } = fieldFilter({ project })
  const [{ threads, older }, read, decisions, identities, people] = await Promise.all([
    actor.board.threads({
      channel: space.path,
      limit: 50,
      before: before || undefined,
      text: search || undefined,
      label,
    }),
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
  const rows = threads.filter((r) => !r.message.deleted && r.message.channel === space.path)
  const included = new Set(rows.map((r) => r.message.id))
  if (older && !search && !before) {
    for (const summary of await outstanding(actor, label)) {
      const { id, deleted, channel } = summary.message
      if (included.has(id) || deleted || channel !== space.path) continue
      rows.push(summary)
      included.add(id)
    }
  }
  if (!search && !before && !project) {
    for (const row of reviews.values()) {
      if (included.has(row.taskId) || !isOpenDecision(row.status)) continue
      const extra = await actor.board.thread(row.taskId, { limit: 1 }).catch((error) => {
        if (asBoardError(error)?.status === 404) return null
        throw error
      })
      if (extra && !extra.message.deleted && extra.message.channel === space.path)
        rows.push({ message: extra.message, last: extra.replies.at(-1) ?? null, replies: extra.replies.length })
    }
  }
  function describe({ message, last, replies }: ThreadSummaryView): FeedItem {
    const task = taskSnapshot(message)
    const review = reviews.get(message.id)
    const current = threadRevision(message, last, review)
    const progress = requestProgress(task?.state ?? 'message', review, viewer.person?.userId ?? null)
    const holder = task?.claimedBy ?? task?.assignee ?? null
    const settled = !review || review.status === 'superseded' || review.status === 'revision'
    const assignee = !settled && (progress.state === 'blocked' || progress.phase === 'answered') ? review.handle : holder
    const creator = handleOf(message)
    const stamp = review?.decidedAt ?? review?.createdAt
    const updated = [(last ?? message).createdAt, stamp?.toISOString() ?? ''].sort().at(-1)!
    return {
      ...progress,
      space,
      id: message.id,
      author: named(creator),
      assignee: assignee ? named(assignee) : null,
      title: mentionsAsHandles(message.text, mentions).split('\n')[0].slice(0, 200),
      last: task?.result ?? task?.reason ?? (last && !last.deleted ? mentionsAsHandles(last.text, mentions).slice(0, 120) : ''),
      activity: updated,
      replies,
      mine:
        progress.decides ||
        [assignee, creator].some((handle) => handle && (handle === actor.profile || identities.get(handle)?.userId === person.userId)),
      project: task?.project ?? '',
      due: task?.due ?? '',
      unread: viewer.person !== null && history.get(message.id) !== current && (Boolean(task) || handleOf(last ?? message) !== actor.profile),
    }
  }
  return { items: rows.map(describe).sort((a, b) => b.activity.localeCompare(a.activity)), older }
}

export async function openAssignments(actor: HumanActor) {
  const { items } = await activity(actor)
  return items.filter(({ state }) => state === 'failed' || (state !== 'message' && !isFinished(state)))
}

export function visibleIn(row: FeedItem, filter: Filter) {
  switch (filter) {
    case 'decision':
      return row.decides
    case 'ready':
      return row.state === 'ready'
    case 'results':
      return row.state === 'completed'
    case 'mine':
      return row.mine
    case 'projects':
      return !!row.project
    default:
      return true
  }
}

export async function teamOverview(user: { userId: string; handle: string }, spaces: Space[]) {
  const active = spaces.filter((s) => isShared(s) && s.status === 'active' && s.side === 'team')
  const rows: FeedItem[] = []
  const missed: string[] = []
  const partial: string[] = []
  for (let i = 0; i < active.length; i += 4)
    await Promise.all(
      active.slice(i, i + 4).map(async (space) => {
        try {
          const feed = await activity(await actorIn(user, space))
          if (feed.older) partial.push(space.name)
          rows.push(
            ...feed.items.filter(
              (row) =>
                row.decides ||
                row.state === 'ready' ||
                row.state === 'blocked' ||
                row.state === 'failed' ||
                (row.unread && ['completed', 'message'].includes(row.state)),
            ),
          )
        } catch (error) {
          console.error('[t-board] space feed not loaded:', error)
          missed.push(space.name)
        }
      }),
    )
  const priority = (r: FeedItem) => (r.decides ? 0 : isStalled(r) || r.state === 'failed' ? 1 : r.state === 'completed' ? 3 : 2)
  rows.sort((a, b) => priority(a) - priority(b) || b.activity.localeCompare(a.activity))
  return { rows, missed, partial }
}
