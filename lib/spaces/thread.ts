import 'server-only'
import type { MessageView } from '@vercel/board'
import { sql } from 'drizzle-orm'

import { team } from '@/lib/board'
import { handleOf } from '@/lib/board/actors'
import { boardPrincipal } from '@/lib/board/connection'
import { asBoardError } from '@/lib/board/errors'
import { MESSAGE_ID_PATTERN } from '@/lib/board/limits'
import { db } from '@/lib/db'
import { spaceRead } from '@/lib/db/schema'
import { taskCapabilities } from '@/lib/tasks/policy'
import { taskSnapshot } from '@/lib/tasks/snapshot'

import type { HumanActor } from './actor'
import { decisionHistory } from './decisions'
import type { Decision } from './decisions'
import { requestProgress } from './request-state'
import type { RequestProgress } from './request-state'
import type { Reader } from './viewer'

const PAGE = 80
export const MAX_REVISION = 320

const NOTHING = { promote: false, claim: false, held: false, reopen: false, ask: false, assign: false, cancel: false }

export const threadRevision = (message: MessageView, latest?: MessageView | null, review?: { id: string; status: string }) =>
  [message.version, latest?.id, latest?.version, review?.id, review?.status].join('.')

interface Conversation {
  root: MessageView
  task: ReturnType<typeof taskSnapshot>
  record?: Decision
  progress: RequestProgress
}

const capabilities = async (actor: HumanActor, { root, task, record, progress }: Conversation): Promise<typeof NOTHING> => {
  if (!task) {
    return { ...NOTHING, promote: handleOf(root) === actor.profile }
  }
  const [identities, principal] = await Promise.all([actor.identities(), boardPrincipal(team)])
  const { claim, held, reopen, assign, cancel, revise } = taskCapabilities(task.root, actor, identities, principal)
  const ask = held || (revise && record?.requestedBy === actor.profile && progress.phase !== 'answered')
  return { promote: false, claim, held, reopen, ask, assign, cancel }
}

export type SharedThread = NonNullable<Awaited<ReturnType<typeof sharedThread>>>

export const sharedThread = async (actor: HumanActor, viewer: Reader, id: string, after?: string) => {
  if (!MESSAGE_ID_PATTERN.test(id) || (after !== undefined && !MESSAGE_ID_PATTERN.test(after))) {
    return null
  }
  const [thread, history] = await Promise.all([
    actor.board.thread(id, { after: after ?? id, limit: PAGE + 1 }).catch((error: unknown) => {
      if ([400, 403, 404].includes(asBoardError(error)?.status ?? 0)) {
        return null
      }
      throw error
    }),
    decisionHistory(actor.shared.space.id, id),
  ])
  if (!thread || thread.message.deleted || thread.message.id !== id || thread.message.channel !== actor.shared.space.path) {
    return null
  }
  const root = thread.message
  const task = taskSnapshot(root)
  const [record] = history
  const replies = thread.replies.slice(0, PAGE).filter((reply) => !reply.deleted)
  const progress = requestProgress(task?.state ?? 'message', record, viewer.person?.userId ?? null)
  return {
    root,
    replies,
    history,
    task,
    progress,
    can: viewer.person ? await capabilities(actor, { root, task, record, progress }) : NOTHING,
    revision: threadRevision(root, replies.at(-1), record),
    more: thread.replies.length > PAGE ? thread.replies[PAGE - 1].id : null,
  }
}

export const markSeen = async (actor: HumanActor, threadId: string, revision: string): Promise<boolean> => {
  const saved = { threadId, organizationId: actor.shared.space.id, userId: actor.person.userId, revision }
  await actor.shared.live()
  const written = await db
    .insert(spaceRead)
    .values(saved)
    .onConflictDoUpdate({
      target: [spaceRead.userId, spaceRead.organizationId, spaceRead.threadId],
      set: { revision },
      setWhere: sql`${spaceRead.revision}<>${revision}`,
    })
    .returning({ threadId: spaceRead.threadId })
  return written.length > 0
}
