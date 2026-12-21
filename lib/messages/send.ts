import 'server-only'
import type { Board } from '@vercel/board'

import { boardDeployment } from '@/lib/board/connection'
import { MAX_TEXT } from '@/lib/board/limits'
import { scopedBoard } from '@/lib/board/scope'
import { rootContaining } from '@/lib/board/threads'
import { channelAccess, channelVisibility, INTERNAL_SCOPE, isReadable } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import { devMessagePosted, startsDev } from '@/lib/dev-agent/app'
import { MentionError } from '@/lib/mentions'
import { withExactMentions } from '@/lib/people'
import type { TaskPerson } from '@/lib/tasks/policy'

import { fileProblem } from './attachments'
import { MessageRefusalError } from './refusal'
import { scheduleProblem } from './repeats'
import type { Repeat } from './repeats'

type MessageTarget = { channel: string } | { thread: string }

interface MessageContent {
  text: string
  files: File[]
  to?: string
  noSync?: boolean
}

export const checkContent = (text: string, files: File[]) => {
  const problem = fileProblem(files)
  if (problem !== null) {
    throw new MessageRefusalError(problem)
  }
  if (!text || text.length > MAX_TEXT) {
    throw new MessageRefusalError(`Il messaggio deve avere tra 1 e ${MAX_TEXT} caratteri.`)
  }
}

const placeFor = async (member: TaskPerson, target: MessageTarget) => {
  const access = await channelAccess(pool, member.userId, INTERNAL_SCOPE)
  const root = 'thread' in target ? await rootContaining(target.thread, access) : null
  const channel = 'thread' in target ? root?.channel : target.channel
  if (channel === undefined || !access.canRead(channel)) {
    throw new MessageRefusalError('Canale non trovato.')
  }
  return { channel, root: root?.id ?? null, board: scopedBoard(access, member.handle, true, channel) }
}

const exactText = async (member: TaskPerson, channel: string, { text, to }: MessageContent) => {
  try {
    return await withExactMentions(text, member, channel, { to })
  } catch (error) {
    throw error instanceof MentionError ? new MessageRefusalError('Destinatario non disponibile in questo canale.') : error
  }
}

const upload = async (member: TaskPerson, board: Board, channel: string, files: File[]) => {
  if (!files.length) {
    return {}
  }
  const attachments = await Promise.all(files.map(async (file) => await board.upload({ name: file.name, data: file })))
  if (!isReadable(await channelVisibility(pool, channel, member.userId, INTERNAL_SCOPE))) {
    throw new MessageRefusalError('Canale non disponibile.')
  }
  return { attachments }
}

export const postMessage = async (member: TaskPerson, target: MessageTarget, content: MessageContent & { id: string }) => {
  checkContent(content.text, content.files)
  const { channel, board } = await placeFor(member, target)
  const text = await exactText(member, channel, content)
  const payload = { id: content.id, text, noSync: content.noSync, ...(await upload(member, board, channel, content.files)) }
  const message = 'thread' in target ? await board.reply(target.thread, payload) : await board.post(channel, payload)
  await devMessagePosted(member, message)
  return message
}

export const scheduleMessage = async (
  member: TaskPerson,
  target: MessageTarget,
  content: MessageContent,
  when: { at: string; every?: Repeat }
) => {
  checkContent(content.text, content.files)
  const { channel, root, board } = await placeFor(member, target)
  const late = scheduleProblem(when.at)
  if (late !== null) {
    throw new MessageRefusalError(late)
  }
  if (content.files.length && !boardDeployment().scheduledFiles) {
    throw new MessageRefusalError('Per programmare il messaggio, rimuovi gli allegati.')
  }
  const text = await exactText(member, channel, content)
  if (await startsDev(member, { text, re: root, channel })) {
    throw new MessageRefusalError('Per avviare Dev invia subito il messaggio.')
  }
  const payload = { text, noSync: content.noSync, ...(await upload(member, board, channel, content.files)) }
  return await board.schedule('thread' in target ? { re: target.thread } : channel, { ...payload, ...when })
}
