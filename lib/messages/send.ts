import 'server-only'
import type { Board } from '@vercel/board'

import { boardDeployment } from '@/lib/board/connection'
import { MAX_TEXT } from '@/lib/board/limits'
import { scopedBoard } from '@/lib/board/scope'
import { rootContaining } from '@/lib/board/threads'
import { internalAccess } from '@/lib/channels/directory'
import type { ChannelAccess } from '@/lib/channels/visibility'
import { devMessagePosted, startsDev } from '@/lib/dev-agent/app'
import { MentionError } from '@/lib/mentions'
import { withExactMentions } from '@/lib/people'
import type { TaskPerson } from '@/lib/tasks/policy'
import { demand, UserError } from '@/lib/user-error'

import { fileProblem } from './attachments'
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
    throw new UserError(problem)
  }
  demand(text !== '' && text.length <= MAX_TEXT, `Il messaggio deve avere tra 1 e ${MAX_TEXT} caratteri.`)
}

const placeFor = async (member: TaskPerson, target: MessageTarget) => {
  const access = await internalAccess(member.userId)
  const root = 'thread' in target ? await rootContaining(target.thread, access) : null
  const channel = 'thread' in target ? root?.channel : target.channel
  demand(channel !== undefined && access.canRead(channel), 'Canale non trovato.')
  return { access, channel, root: root?.id ?? null, board: scopedBoard(access, member.handle, true, channel) }
}

const exactText = async (member: TaskPerson, channel: string, { text, to }: MessageContent) => {
  try {
    return await withExactMentions(text, member, channel, { to })
  } catch (error) {
    throw error instanceof MentionError ? new UserError('Destinatario non disponibile in questo canale.') : error
  }
}

export const uploadFiles = async (board: Board, files: File[]) =>
  await Promise.all(files.map(async (file) => await board.upload({ name: file.name, data: file })))

const upload = async (access: ChannelAccess, board: Board, channel: string, files: File[]) => {
  const attachments = await uploadFiles(board, files)
  const live = files.length ? await access.recheck() : access
  demand(live.canRead(channel), 'Canale non disponibile.')
  return attachments
}

export const postMessage = async (member: TaskPerson, target: MessageTarget, content: MessageContent & { id: string }) => {
  checkContent(content.text, content.files)
  const { access, channel, board } = await placeFor(member, target)
  const text = await exactText(member, channel, content)
  const payload = { id: content.id, text, noSync: content.noSync, attachments: await upload(access, board, channel, content.files) }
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
  const { access, channel, root, board } = await placeFor(member, target)
  const late = scheduleProblem(when.at)
  if (late !== null) {
    throw new UserError(late)
  }
  demand(content.files.length === 0 || boardDeployment().scheduledFiles, 'Per programmare il messaggio, rimuovi gli allegati.')
  const text = await exactText(member, channel, content)
  demand(!(await startsDev(member, { text, re: root, channel })), 'Per avviare Dev invia subito il messaggio.')
  const attachments = await upload(access, board, channel, content.files)
  return await board.schedule('thread' in target ? { re: target.thread } : channel, { text, noSync: content.noSync, attachments, ...when })
}
