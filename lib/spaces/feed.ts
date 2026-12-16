import 'server-only'
import type { MessageView, ThreadSummaryView } from '@vercel/board'
import { and, eq, sql } from 'drizzle-orm'
import { authorOf, handleOf } from '@/lib/board/actors'
import { asBoardError } from '@/lib/board/errors'
import { mentionsAsHandles } from '@/lib/board/mention-text'
import { pages } from '@/lib/board/pages'
import { db, pool } from '@/lib/db'
import { spaceRead } from '@/lib/db/schema'
import { MESSAGE_ID_PATTERN } from '@/lib/inputs'
import { fieldFilter } from '@/lib/tasks/labels'
import { taskQueuePage } from '@/lib/tasks/queue'
import { taskSnapshot } from '@/lib/tasks/snapshot'
import { type HumanActor, humanActor } from './actor'
import { decisionHistory, type Decision } from './decisions'
import { agentMentions, webName } from './directory'
import { INTERNAL, type Space } from './model'

export const FILTERS = {
  all: 'Tutto',
  decision: 'Da decidere',
  ready: 'Da prendere',
  mine: 'Il mio lavoro',
  results: 'Risultati',
  projects: 'Progetti',
} as const
export type Filter = keyof typeof FILTERS

export type FeedItem = {
  id: string
  title: string
  last: string
  activity: string
  createdBy: string
  creatorAgent?: { name: string; via?: string }
  nextAgent?: { name: string; via?: string }
  assigned: string | null
  replies: number
  state: NonNullable<ReturnType<typeof taskSnapshot>>['state'] | 'message'
  decision: boolean
  decisionStatus?: Decision['status']
  needsContact: boolean
  mine: boolean
  project: string
  due: string
  unread: boolean
  revision: string
  space: Space
}

function revision(message: MessageView, latest?: MessageView | null, review?: { id: string; status: string }) {
  return [message.version, latest?.id, latest?.version, review?.id, review?.status].join('.')
}

type Review = Pick<Decision, 'id' | 'taskId' | 'status' | 'deciderId' | 'expiresAt' | 'createdAt' | 'decidedAt'> & { handle: string | null }

async function outstanding(actor: HumanActor, label?: string[]) {
  const { board, space } = actor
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

export async function activity(actor: HumanActor, options: { before?: string; q?: string; project?: string; limit?: number } = {}) {
  const { space, person } = actor
  const { label } = fieldFilter({ project: options.project })
  const [{ threads, older }, read, decisions, identities] = await Promise.all([
    actor.board.threads({
      channel: space.path,
      limit: options.limit ?? 50,
      before: options.before,
      text: options.q,
      label,
    }),
    db
      .select()
      .from(spaceRead)
      .where(and(eq(spaceRead.organizationId, space.id), eq(spaceRead.userId, person.userId))),
    pool.query<Review>(
      `select distinct on (d."taskId") d.id,d."taskId",d.status,d."deciderId",d."expiresAt",d."createdAt",d."decidedAt",p.handle
      from space_decision d left join profile p on p."userId"=d."deciderId" where d."organizationId"=$1 order by d."taskId",d.version desc`,
      [space.id],
    ),
    actor.identities(),
  ])
  const mentions = await agentMentions(identities)
  function agent(handle: string | null) {
    if (!handle) return
    const author = authorOf(handle, identities)
    if (author.kind === 'external-agent' && author.via) return { name: webName(author.name), via: author.via }
  }
  const reviews = new Map(decisions.rows.map((r) => [r.taskId, r]))
  const history = new Map(read.map((r) => [r.threadId, r.revision]))
  const rows = threads.filter((r) => !r.message.deleted && r.message.channel === space.path)
  const included = new Set(rows.map((r) => r.message.id))
  if (older && !options.q && !options.before) {
    for (const summary of await outstanding(actor, label)) {
      const { id, deleted, channel } = summary.message
      if (included.has(id) || deleted || channel !== space.path) continue
      rows.push(summary)
      included.add(id)
    }
  }
  if (!options.q && !options.before && !options.project) {
    for (const row of reviews.values()) {
      if (included.has(row.taskId) || !['answered', 'waiting', 'preparing'].includes(row.status)) continue
      const extra = await actor.board.thread(row.taskId, { limit: 1 }).catch((error) => {
        if (asBoardError(error)?.status === 404) return null
        throw error
      })
      if (extra && !extra.message.deleted && extra.message.channel === space.path)
        rows.push({ message: extra.message, last: extra.replies.at(-1) ?? null, replies: extra.replies.length })
    }
  }
  await actor.live()
  function describe({ message, last, replies }: ThreadSummaryView): FeedItem {
    const task = taskSnapshot(message)
    const review = reviews.get(message.id)
    const current = revision(message, last, review)
    const waiting = task?.state === 'blocked'
    const decision = Boolean(
      review?.deciderId === person.userId &&
      (review.status === 'answered' || (waiting && review.status === 'waiting' && review.expiresAt > new Date())),
    )
    const assigned =
      (waiting || review?.status === 'answered') && review && !['superseded', 'revision'].includes(review.status)
        ? review.handle
        : (task?.claimedBy ?? task?.assignee ?? null)
    const creator = handleOf(message)
    const stamp = review?.decidedAt ?? review?.createdAt
    const updated = [(last ?? message).createdAt, stamp?.toISOString() ?? ''].sort().at(-1)!
    return {
      space,
      id: message.id,
      creatorAgent: agent(creator),
      nextAgent: agent(assigned),
      title: mentionsAsHandles(message.text, mentions).split('\n')[0].slice(0, 200),
      last: task?.result ?? task?.reason ?? (last && !last.deleted ? mentionsAsHandles(last.text, mentions).slice(0, 120) : ''),
      activity: updated,
      createdBy: creator,
      assigned,
      replies,
      state: task?.state ?? 'message',
      decision,
      decisionStatus: review?.status,
      needsContact: Boolean(
        waiting &&
        (!review || !review.handle || review.status === 'superseded' || (review.status === 'waiting' && review.expiresAt <= new Date())),
      ),
      mine:
        decision ||
        [assigned, creator].some((handle) => handle && (handle === actor.profile || identities.get(handle)?.userId === person.userId)),
      project: task?.project ?? '',
      due: task?.due ?? '',
      unread: history.get(message.id) !== current && (Boolean(task) || handleOf(last ?? message) !== actor.profile),
      revision: current,
    }
  }
  return { items: rows.map(describe).sort((a, b) => b.activity.localeCompare(a.activity)), older }
}

export function visibleIn(row: FeedItem, filter: Filter) {
  switch (filter) {
    case 'decision':
      return row.decision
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

export async function sharedThread(actor: HumanActor, id: string, after?: string) {
  if (!MESSAGE_ID_PATTERN.test(id) || (after && !MESSAGE_ID_PATTERN.test(after))) return null
  const limit = 80
  const thread = await actor.board.thread(id, { after: after || id, limit: limit + 1 }).catch((error) => {
    if ([400, 403, 404].includes(asBoardError(error)?.status ?? 0)) return null
    throw error
  })
  if (!thread || thread.message.deleted || thread.message.id !== id || thread.message.channel !== actor.space.path) return null
  const history = await decisionHistory(actor.space.id, id)
  const replies = thread.replies.slice(0, limit).filter((reply) => !reply.deleted)
  await actor.live()
  return {
    root: thread.message,
    replies,
    history,
    task: taskSnapshot(thread.message),
    revision: revision(thread.message, replies.at(-1), history[0]),
    more: thread.replies.length > limit ? thread.replies[limit - 1].id : null,
  }
}

export async function markSeen(actor: HumanActor, threadId: string, revision: string) {
  if (!MESSAGE_ID_PATTERN.test(threadId) || !revision || revision.length > 320) return
  const saved = { threadId, organizationId: actor.space.id, userId: actor.person.userId, revision }
  await actor.live()
  await db
    .insert(spaceRead)
    .values(saved)
    .onConflictDoUpdate({
      target: [spaceRead.userId, spaceRead.organizationId, spaceRead.threadId],
      set: { revision },
      setWhere: sql`${spaceRead.revision}<>${revision}`,
    })
}

export async function studioOverview(user: { userId: string; handle: string }, spaces: Space[]) {
  const active = spaces.filter((s) => s.id !== INTERNAL && s.status === 'active' && s.side === 'studio')
  const rows: FeedItem[] = []
  const missed: string[] = []
  const partial: string[] = []
  for (let i = 0; i < active.length; i += 4)
    await Promise.all(
      active.slice(i, i + 4).map(async (space) => {
        try {
          const feed = await activity(await humanActor(user, space.path))
          if (feed.older) partial.push(space.name)
          rows.push(
            ...feed.items.filter(
              (row) =>
                row.decision ||
                row.state === 'ready' ||
                row.state === 'blocked' ||
                row.state === 'failed' ||
                (row.unread && ['completed', 'message'].includes(row.state)),
            ),
          )
        } catch {
          missed.push(space.name)
        }
      }),
    )
  const priority = (r: FeedItem) => (r.decision ? 0 : r.needsContact || r.state === 'failed' ? 1 : r.state === 'completed' ? 3 : 2)
  rows.sort((a, b) => priority(a) - priority(b) || b.activity.localeCompare(a.activity))
  return { rows, missed, partial }
}
