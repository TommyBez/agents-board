import 'server-only'
import type { MessageView } from '@vercel/board'
import { ne } from 'drizzle-orm'

import { team } from '@/lib/board'
import { handleOf } from '@/lib/board/actors'
import { boardPrincipal } from '@/lib/board/connection'
import { orNull } from '@/lib/board/errors'
import { MESSAGE_ID_PATTERN } from '@/lib/board/limits'
import { db } from '@/lib/db'
import { spaceRead } from '@/lib/db/schema'
import { taskCapabilities } from '@/lib/tasks/policy'
import type { TaskRoot } from '@/lib/tasks/policy'
import { taskSnapshot } from '@/lib/tasks/snapshot'

import type { HumanActor } from './actor'
import { decisionHistory } from './decisions'
import type { Decision } from './decisions'
import { requestProgress } from './request-state'
import type { RequestProgress } from './request-state'
import type { Reader } from './viewer'

const PAGE = 80
export const MAX_REVISION = 320

const NOTHING = { claim: false, held: false, reopen: false, ask: false, assign: false, cancel: false }

export const threadRevision = (message: MessageView, latest?: MessageView | null, review?: { id: string; status: string }) =>
  [message.version, latest?.id, latest?.version, review?.id, review?.status].join('.')

const capabilities = async (actor: HumanActor, root: TaskRoot, record: Decision | undefined, { phase }: RequestProgress) => {
  const [identities, principal] = await Promise.all([actor.identities(), boardPrincipal(team)])
  const can = taskCapabilities(root, actor, identities, principal)
  return { ...can, ask: can.held || (can.revise && record?.requestedBy === actor.profile && phase !== 'answered') }
}

export type SharedThread = NonNullable<Awaited<ReturnType<typeof sharedThread>>>

export const sharedThread = async (actor: HumanActor, viewer: Reader, id: string, after?: string) => {
  if (!MESSAGE_ID_PATTERN.test(id) || (after !== undefined && !MESSAGE_ID_PATTERN.test(after))) {
    return null
  }
  const [thread, history] = await Promise.all([
    orNull(actor.board.thread(id, { after: after ?? id, limit: PAGE + 1 }), [400, 403, 404]),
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
    promote: viewer.person !== null && !task && handleOf(root) === actor.profile,
    can: viewer.person && task ? await capabilities(actor, task.root, record, progress) : NOTHING,
    revision: threadRevision(root, replies.at(-1), record),
    more: thread.replies.length > PAGE ? thread.replies[PAGE - 1].id : null,
  }
}

export const markSeen = async ({ person, shared }: HumanActor, threadId: string, revision: string): Promise<boolean> => {
  await shared.live()
  const { rowCount } = await db
    .insert(spaceRead)
    .values({ threadId, organizationId: shared.space.id, userId: person.userId, revision })
    .onConflictDoUpdate({
      target: [spaceRead.userId, spaceRead.organizationId, spaceRead.threadId],
      set: { revision },
      setWhere: ne(spaceRead.revision, revision),
    })
  return rowCount === 1
}
