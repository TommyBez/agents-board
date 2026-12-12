import 'server-only'
import type { Board } from '@vercel/board'
import { actorHandle, type Identities } from '@/lib/board/actors'
import { namesProfile } from '@/lib/board/connection'
import { mentionedActors } from '@vercel/board/schemas'
import { readableChannel } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import { listMentionable, withExactMentions } from '@/lib/people'
import type { TaskViewer } from './permissions'
import type { TaskRoot } from './policy'

export async function ownerQuestion(root: TaskRoot, reason: string, member: TaskViewer, identities: Identities) {
  const scope = await readableChannel(pool, root.channel, member.userId)
  if (!scope) return null
  const author = actorHandle(root.task.by)
  const handle = identities.get(author)?.userHandle ?? author
  const directory = async () => identities
  const { people } = await listMentionable(member, scope, directory)
  if (!people.some((person) => person.handle === handle)) return null
  const text = await withExactMentions(`@${handle} ${reason}`, member, root.channel, directory)
  return { handle, text }
}

// The hold has already ended the lease. A failed notification is not a failed
// settlement. A client must never retry the settlement to deliver the question.
export async function postQuestion(board: Board, root: TaskRoot, question: { handle: string; text: string }) {
  const owner = question.handle
  try {
    const post = await board.reply(root.id, { text: question.text, noSync: true })
    const resolved = mentionedActors(post.text).some((actor) => namesProfile(actor, owner))
    return { owner, reply: post.id, resolved }
  } catch {
    return { owner, reply: null, resolved: false }
  }
}

export async function replyAndUnblock(writer: Board, owner: Board, root: TaskRoot, answer: { id: string; text: string; after?: string }) {
  const reply = await writer.reply(root.id, { ...answer, noSync: true })
  try {
    // Reply and unblock are two distinct Board operations. If another worker
    // has moved the task in the meantime, the newer hold must stand.
    const current = (await writer.thread(root.id, { limit: 1 })).message.task
    if (current?.state !== 'blocked' || current.epoch !== root.task.epoch || current.blocked?.reason !== root.task.blocked?.reason) {
      return { reply: reply.id, outcome: 'changed' as const }
    }
    await owner.tasks.unblock(root.id)
    return { reply: reply.id, outcome: 'unblocked' as const }
  } catch {
    return { reply: reply.id, outcome: 'unconfirmed' as const }
  }
}
