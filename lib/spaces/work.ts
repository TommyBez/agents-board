import 'server-only'
import { and, eq, sql } from 'drizzle-orm'

import { handleOf } from '@/lib/board/actors'
import { readableRoot } from '@/lib/board/threads'
import { threadPath } from '@/lib/channels/routes'
import { db } from '@/lib/db'
import { member, spaceDiscussion } from '@/lib/db/schema'
import { mentionsDev } from '@/lib/dev-agent/identity'
import { idempotentMessageId } from '@/lib/inputs'
import { checkContent, postMessage } from '@/lib/messages/send'
import type { SessionMember } from '@/lib/session'
import { assignTask, taskRootOf } from '@/lib/tasks/commands'
import { createTask, promoteThread } from '@/lib/tasks/creation'
import { fieldLabels, validFields } from '@/lib/tasks/labels'
import type { TaskRoot } from '@/lib/tasks/policy'

import type { HumanActor } from './actor'
import { withExactMentions } from './directory'
import { assignmentText, expectedLabel } from './expected-result'
import { INTERNAL } from './identity'
import { SpaceError } from './model'
import { sharedThreadPath } from './routes'
import { openSession } from './session'

export interface Post {
  clientId: string
  text: string
  files: File[]
}

const stale = 'La conversazione è cambiata. Aggiorna e verifica di nuovo.'

export const dismissWelcome = async (actor: HumanActor) => {
  await db
    .update(member)
    .set({ welcomedAt: sql`now()` })
    .where(and(eq(member.userId, actor.person.userId), eq(member.organizationId, actor.shared.space.id)))
}

const spaceMessageId = ({ person, shared }: HumanActor, kind: 'post' | 'assign' | 'reply' | 'internal', clientId: string, thread = '') =>
  idempotentMessageId(`${shared.space.id}:${person.userId}:${kind}:${thread}`, clientId)

const conversationAt = async (actor: HumanActor, id: string) => {
  const root = await readableRoot(id, await actor.shared.live())
  if (!root || root.channel !== actor.shared.space.path) {
    throw new SpaceError(stale)
  }
  return root
}

const upload = async ({ board }: HumanActor, files: File[]) =>
  files.length ? await Promise.all(files.map(async (file) => await board.upload({ name: file.name, data: file }))) : undefined

const contents = async (actor: HumanActor, id: string, { text, files, to }: Post & { to?: string }) => {
  const { access, identities } = actor
  const { space } = actor.shared
  const body = await withExactMentions(text, space, access.at(space.path), { to, identities })
  const attachments = await upload(actor, files)
  await actor.shared.live()
  return { id: `space-${id}`, text: body, attachments, noSync: true }
}

const posted = async (actor: HumanActor, thread: string) => {
  await dismissWelcome(actor)
  return sharedThreadPath(actor.shared.space.path, thread)
}

export const startConversation = async (actor: HumanActor, input: Post & { to: string }) => {
  checkContent(input.text, input.files)
  const id = spaceMessageId(actor, 'post', input.clientId)
  const message = await actor.board.post(actor.shared.space.path, await contents(actor, id, input))
  return await posted(actor, message.id)
}

export const replyToConversation = async (actor: HumanActor, input: Post & { thread: string; to?: string }) => {
  checkContent(input.text, input.files)
  const root = await conversationAt(actor, input.thread)
  const id = spaceMessageId(actor, 'reply', input.clientId, root.id)
  await actor.board.reply(root.id, await contents(actor, id, input))
  return await posted(actor, root.id)
}

export const discussInternally = async (
  actor: HumanActor,
  person: SessionMember,
  input: { clientId: string; thread: string; channel: string; text: string }
) => {
  const { space, live } = actor.shared
  const { clientId, channel, text } = input
  const root = await conversationAt(actor, input.thread)
  if (space.side !== 'team') {
    throw new SpaceError(stale)
  }
  if (mentionsDev(text)) {
    throw new SpaceError('Da uno spazio cliente non puoi coinvolgere Dev. Togli @dev dal messaggio.')
  }
  await live()
  const inside = await openSession(person, INTERNAL)
  if (!inside) {
    throw new SpaceError('Canale non trovato.')
  }
  const message = { id: spaceMessageId(actor, 'internal', clientId, root.id), text, files: [], noSync: true }
  const { id } = await postMessage(inside, { channel }, message)
  await db.insert(spaceDiscussion).values({ internalId: id, organizationId: space.id, threadId: root.id }).onConflictDoNothing()
  return threadPath(INTERNAL, channel, id)
}

export const assignRequest = async (actor: HumanActor, input: Post & { to: string; expected: string; project: string; due: string }) => {
  const { clientId, text, files, to, expected, project, due } = input
  checkContent(text, files)
  const fields = { project, due, priority: 'normal' as const }
  if (!validFields(fields)) {
    throw new SpaceError('Controlla il progetto e la scadenza.')
  }
  const { task } = await createTask(actor, actor.shared.space.path, {
    id: `space-${spaceMessageId(actor, 'assign', clientId)}`,
    needs: [],
    assignee: to,
    labels: fieldLabels(fields),
    attachments: async () => await upload(actor, files),
    text: assignmentText(text, expected),
  })
  return await posted(actor, task.id)
}

export const promoteRequest = async (actor: HumanActor, input: { message: string; revision: number; to: string; expected: string }) => {
  const { message, revision, to, expected } = input
  const original = await conversationAt(actor, message)
  if (original.task || original.revision !== revision || handleOf(original) !== actor.profile) {
    throw new SpaceError(stale)
  }
  const promoted = await promoteThread(actor, original, message, { needs: [], assignee: to, labels: expectedLabel(expected) })
  if (!promoted.labeled) {
    throw new SpaceError('Incarico creato. Verifica responsabile e risultato nel thread prima di continuare.')
  }
}

export const requestAt = async (actor: HumanActor, id: string, epoch: number): Promise<TaskRoot> => {
  const root = taskRootOf(await conversationAt(actor, id))
  if (root.task.epoch !== epoch) {
    throw new SpaceError(stale)
  }
  return root
}

export const handOver = async (actor: HumanActor, root: TaskRoot, input: { to: string; reason: string; expected: string | null }) => {
  const { access, identities } = actor
  const note = `Cambio di responsabile · ${input.reason}`
  const text = await withExactMentions(note, actor.shared.space, access.at(root.channel), { to: input.to, identities })
  await assignTask(actor, root, input.to, input.expected)
  await actor.board.reply(root.id, { text, noSync: true })
}
