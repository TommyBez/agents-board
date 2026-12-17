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
import { assignTask, taskRootOf } from '@/lib/tasks/commands'
import { createTask, promoteThread } from '@/lib/tasks/creation'
import { fieldLabels, validFields } from '@/lib/tasks/labels'
import type { TaskRoot } from '@/lib/tasks/policy'
import type { HumanActor } from './actor'
import { sharedText } from './directory'
import { assignmentText, expectedLabel } from './expected-result'
import { SpaceError } from './model'
import { sharedThreadPath } from './routes'

export interface Post {
  clientId: string
  text: string
  files: File[]
}

const stale = 'La conversazione è cambiata. Aggiorna e verifica di nuovo.'

export async function dismissWelcome(actor: HumanActor) {
  await db
    .update(member)
    .set({ welcomedAt: sql`now()` })
    .where(and(eq(member.userId, actor.person.userId), eq(member.organizationId, actor.shared.space.id)))
}

function spaceMessageId({ person, shared }: HumanActor, kind: 'post' | 'assign' | 'reply' | 'internal', clientId: string, thread = '') {
  return idempotentMessageId(`${shared.space.id}:${person.userId}:${kind}:${thread}`, clientId)
}

async function conversationAt(actor: HumanActor, id: string) {
  const root = await readableRoot(id, await actor.shared.live())
  if (!root || root.channel !== actor.shared.space.path) throw new SpaceError(stale)
  return root
}

async function upload({ board }: HumanActor, files: File[]) {
  return files.length ? Promise.all(files.map((file) => board.upload({ name: file.name, data: file }))) : undefined
}

async function contents(actor: HumanActor, id: string, { text, files, to }: Post & { to?: string }) {
  const body = await sharedText(actor.shared.space, text, to)
  const attachments = await upload(actor, files)
  await actor.shared.live()
  return { id: 'space-' + id, text: body, attachments, noSync: true }
}

async function posted(actor: HumanActor, thread: string) {
  await dismissWelcome(actor)
  return sharedThreadPath(actor.shared.space.path, thread)
}

export async function startConversation(actor: HumanActor, input: Post & { to: string }) {
  checkContent(input.text, input.files)
  const id = spaceMessageId(actor, 'post', input.clientId)
  const message = await actor.board.post(actor.shared.space.path, await contents(actor, id, input))
  return posted(actor, message.id)
}

export async function replyToConversation(actor: HumanActor, input: Post & { thread: string; to?: string }) {
  checkContent(input.text, input.files)
  const root = await conversationAt(actor, input.thread)
  const id = spaceMessageId(actor, 'reply', input.clientId, root.id)
  await actor.board.reply(root.id, await contents(actor, id, input))
  return posted(actor, root.id)
}

export async function discussInternally(actor: HumanActor, input: { clientId: string; thread: string; channel: string; text: string }) {
  const { space, live } = actor.shared
  const { clientId, channel, text } = input
  const root = await conversationAt(actor, input.thread)
  if (space.side !== 'team') throw new SpaceError(stale)
  if (mentionsDev(text)) throw new SpaceError('Da uno spazio cliente non puoi coinvolgere Dev. Togli @dev dal messaggio.')
  await live()
  const message = { id: spaceMessageId(actor, 'internal', clientId, root.id), text, files: [], noSync: true }
  const { id } = await postMessage(actor.person, { channel }, message)
  await db.insert(spaceDiscussion).values({ internalId: id, organizationId: space.id, threadId: root.id }).onConflictDoNothing()
  return threadPath(channel, id)
}

export async function assignRequest(actor: HumanActor, input: Post & { to: string; expected: string; project: string; due: string }) {
  const { clientId, text, files, to, expected, project, due } = input
  checkContent(text, files)
  const fields = { project, due, priority: 'normal' as const }
  if (!validFields(fields)) throw new SpaceError('Controlla il progetto e la scadenza.')
  const { task } = await createTask(actor, actor.shared.space.path, {
    id: 'space-' + spaceMessageId(actor, 'assign', clientId),
    needs: [],
    assignee: to,
    labels: fieldLabels(fields),
    attachments: () => upload(actor, files),
    text: assignmentText(text, expected),
  })
  return posted(actor, task.id)
}

export async function promoteRequest(actor: HumanActor, input: { message: string; revision: number; to: string; expected: string }) {
  const { message, revision, to, expected } = input
  const original = await conversationAt(actor, message)
  if (original.task || original.revision !== revision || handleOf(original) !== actor.profile) throw new SpaceError(stale)
  const promoted = await promoteThread(actor, original, message, { needs: [], assignee: to, labels: expectedLabel(expected) })
  if (!promoted.labeled) throw new SpaceError('Incarico creato. Verifica responsabile e risultato nel thread prima di continuare.')
}

export async function requestAt(actor: HumanActor, id: string, epoch: number): Promise<TaskRoot> {
  const root = taskRootOf(await conversationAt(actor, id))
  if (root.task.epoch !== epoch) throw new SpaceError(stale)
  return root
}

export async function handOver(actor: HumanActor, root: TaskRoot, input: { to: string; reason: string; expected: string | null }) {
  const text = await sharedText(actor.shared.space, 'Cambio di responsabile · ' + input.reason, input.to)
  await assignTask(actor, root, input.to, input.expected)
  await actor.board.reply(root.id, { text, noSync: true })
}
