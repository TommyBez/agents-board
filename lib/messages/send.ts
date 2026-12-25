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
import { demand, refuse, UserError } from '@/lib/user-error'

import { fileProblem } from './attachments'
import { scheduleProblem } from './repeats'
import type { Repeat } from './repeats'

interface OutgoingMessage {
  channel: string
  re?: string
  text: string
  files: File[]
  to?: string
  noSync?: boolean
}

export const checkContent = (text: string, files: File[]) => {
  refuse(fileProblem(files))
  demand(text !== '' && text.length <= MAX_TEXT, `Il messaggio deve avere tra 1 e ${MAX_TEXT} caratteri.`)
}

const placeFor = async (member: TaskPerson, { channel, re }: OutgoingMessage) => {
  const access = await internalAccess(member.userId)
  const place = re === undefined ? { id: null, channel } : await rootContaining(re, access)
  demand(place && access.canRead(place.channel), 'Canale non trovato.')
  return { access, channel: place.channel, root: place.id, board: scopedBoard(access, member.handle, true, place.channel) }
}

const exactText = async (member: TaskPerson, channel: string, { text, to }: OutgoingMessage) => {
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

export const postMessage = async (member: TaskPerson, message: OutgoingMessage & { id: string }) => {
  const { id, re, files, noSync } = message
  checkContent(message.text, files)
  const { access, channel, board } = await placeFor(member, message)
  const text = await exactText(member, channel, message)
  const payload = { id, text, noSync, attachments: await upload(access, board, channel, files) }
  const posted = re === undefined ? await board.post(channel, payload) : await board.reply(re, payload)
  await devMessagePosted(member, posted)
  return posted
}

export const scheduleMessage = async (member: TaskPerson, message: OutgoingMessage, when: { at: string; every?: Repeat }) => {
  const { re, files, noSync } = message
  checkContent(message.text, files)
  const { access, channel, root, board } = await placeFor(member, message)
  refuse(scheduleProblem(when.at))
  demand(files.length === 0 || boardDeployment().scheduledFiles, 'Per programmare il messaggio, rimuovi gli allegati.')
  const text = await exactText(member, channel, message)
  demand(!(await startsDev(member, { text, re: root, channel })), 'Per avviare Dev invia subito il messaggio.')
  const attachments = await upload(access, board, channel, files)
  return await board.schedule(re === undefined ? channel : { re }, { text, noSync, attachments, ...when })
}
