import 'server-only'
import type { MessageView } from '@vercel/board'
import { sql } from 'drizzle-orm'

import { handleOf } from '@/lib/board/actors'
import { asBoardError } from '@/lib/board/errors'
import { MESSAGE_ID_PATTERN } from '@/lib/board/limits'
import { db } from '@/lib/db'
import { spaceRead } from '@/lib/db/schema'
import { decisionHistory, decisionSides } from '@/lib/tasks/decisions'
import { taskPermissions } from '@/lib/tasks/permissions'
import { taskSnapshot } from '@/lib/tasks/snapshot'

import type { HumanActor } from './actor'
import { requestProgress } from './request-state'
import type { Reader } from './viewer'

const PAGE = 80
export const MAX_REVISION = 320

export const threadRevision = (message: MessageView, latest?: MessageView | null, review?: { id: string; status: string }) =>
  [message.version, latest?.id, latest?.version, review?.id, review?.status].join('.')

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
    decisionHistory(db, actor.space.id, id),
  ])
  if (!thread || thread.message.deleted || thread.message.id !== id || thread.message.channel !== actor.space.path) {
    return null
  }
  const root = thread.message
  const task = taskSnapshot(root)
  const [record] = history
  const replies = thread.replies.slice(0, PAGE).filter((reply) => !reply.deleted)
  const can = viewer.person && task ? taskPermissions(task.root, actor, { identities: await actor.identities(), decision: record }) : null
  return {
    root,
    replies,
    history,
    task,
    progress: requestProgress(task?.root, record, viewer.person?.userId ?? null),
    promotable: viewer.person !== null && !task && handleOf(root) === actor.profile,
    can,
    sides: can?.ask === true ? await decisionSides(db, actor.space.id, root.channel) : [],
    revision: threadRevision(root, replies.at(-1), record),
    more: thread.replies.length > PAGE ? thread.replies[PAGE - 1].id : null,
  }
}

export const markSeen = async (actor: HumanActor, threadId: string, revision: string): Promise<boolean> => {
  const saved = { threadId, organizationId: actor.space.id, userId: actor.person.userId, revision }
  await actor.live()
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
