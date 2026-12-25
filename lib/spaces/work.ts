import 'server-only'
import { and, eq } from 'drizzle-orm'

import { handleOf } from '@/lib/board/actors'
import { readableRoot } from '@/lib/board/threads'
import { internalAccess, listChannels } from '@/lib/channels/directory'
import { threadPath } from '@/lib/channels/routes'
import { db } from '@/lib/db'
import { member, spaceDiscussion } from '@/lib/db/schema'
import { mentionsDev } from '@/lib/dev-agent/identity'
import { idempotentMessageId } from '@/lib/inputs'
import { checkContent, postMessage, uploadFiles } from '@/lib/messages/send'
import { assignTask, taskRootOf } from '@/lib/tasks/commands'
import { createTask, promoteThread } from '@/lib/tasks/creation'
import { fieldLabels, validFields } from '@/lib/tasks/labels'
import type { TaskRoot } from '@/lib/tasks/policy'
import { demand } from '@/lib/user-error'

import type { HumanActor } from './actor'
import { sharedText } from './directory'
import { assignmentText, expectedLabel } from './expected-result'
import { sharedThreadPath } from './routes'

interface Post {
  clientId: string
  text: string
  files: File[]
}

const stale = 'La conversazione è cambiata. Aggiorna e verifica di nuovo.'

export const setPreferences = async ({ person, shared }: HumanActor, values: { reminders: boolean } | { welcomedAt: Date }) => {
  await db
    .update(member)
    .set(values)
    .where(and(eq(member.userId, person.userId), eq(member.organizationId, shared.space.id)))
}

const spaceMessageId = ({ person, shared }: HumanActor, kind: 'post' | 'assign' | 'reply' | 'internal', clientId: string, thread = '') =>
  idempotentMessageId(`${shared.space.id}:${person.userId}:${kind}:${thread}`, clientId)

const conversationAt = async (actor: HumanActor, id: string) => {
  const root = await readableRoot(id, await actor.shared.live())
  demand(root && root.channel === actor.shared.space.path, stale)
  return root
}

const contents = async (actor: HumanActor, id: string, { text, files, to }: Post & { to?: string }) => {
  const body = await sharedText(actor.shared.space, text, to)
  const attachments = await uploadFiles(actor.board, files)
  await actor.shared.live()
  return { id: `space-${id}`, text: body, attachments, noSync: true }
}

const posted = async (actor: HumanActor, thread: string) => {
  await setPreferences(actor, { welcomedAt: new Date() })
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

export const discussionChannels = async (actor: HumanActor) => await listChannels(await internalAccess(actor.person.userId))

export const discussInternally = async (actor: HumanActor, input: { clientId: string; thread: string; channel: string; text: string }) => {
  const { space, live } = actor.shared
  const { clientId, channel, text } = input
  const root = await conversationAt(actor, input.thread)
  demand(space.side === 'team', stale)
  demand(!mentionsDev(text), 'Da uno spazio cliente non puoi coinvolgere Dev. Togli @dev dal messaggio.')
  await live()
  const message = { id: spaceMessageId(actor, 'internal', clientId, root.id), text, files: [], noSync: true }
  const { id } = await postMessage(actor.person, { channel }, message)
  await db.insert(spaceDiscussion).values({ internalId: id, organizationId: space.id, threadId: root.id }).onConflictDoNothing()
  return threadPath(channel, id)
}

export const assignRequest = async (actor: HumanActor, input: Post & { to: string; expected: string; project: string; due: string }) => {
  const { clientId, text, files, to, expected, project, due } = input
  checkContent(text, files)
  const fields = { project, due, priority: 'normal' as const }
  demand(validFields(fields), 'Controlla il progetto e la scadenza.')
  const { task } = await createTask(actor, actor.shared.space.path, {
    id: `space-${spaceMessageId(actor, 'assign', clientId)}`,
    needs: [],
    assignee: to,
    labels: fieldLabels(fields),
    attachments: async () => await uploadFiles(actor.board, files),
    text: assignmentText(text, expected),
  })
  return await posted(actor, task.id)
}

export const promoteRequest = async (actor: HumanActor, input: { message: string; revision: number; to: string; expected: string }) => {
  const { message, revision, to, expected } = input
  const original = await conversationAt(actor, message)
  demand(!original.task && original.revision === revision && handleOf(original) === actor.profile, stale)
  const promoted = await promoteThread(actor, original, message, { needs: [], assignee: to, labels: expectedLabel(expected) })
  demand(promoted.labeled, 'Incarico creato. Verifica responsabile e risultato nel thread prima di continuare.')
}

export const requestAt = async (actor: HumanActor, id: string, epoch: number): Promise<TaskRoot> => {
  const root = taskRootOf(await conversationAt(actor, id))
  demand(root.task.epoch === epoch, stale)
  return root
}

export const handOver = async (actor: HumanActor, root: TaskRoot, input: { to: string; reason: string; expected: string | null }) => {
  const text = await sharedText(actor.shared.space, `Cambio di responsabile · ${input.reason}`, input.to)
  await assignTask(actor, root, input.to, input.expected)
  await actor.board.reply(root.id, { text, noSync: true })
}
