import 'server-only'
import type { Board } from '@vercel/board'

import { boardDeployment } from '@/lib/board/connection'
import { MAX_TEXT } from '@/lib/board/limits'
import { scopedBoard } from '@/lib/board/scope'
import { rootContaining } from '@/lib/board/threads'
import type { Channel } from '@/lib/channels/visibility'
import { devMessagePosted, startsDev } from '@/lib/dev-agent/app'
import { withExactMentions } from '@/lib/spaces/directory'
import type { SpaceSession } from '@/lib/spaces/session'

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

const placeFor = async ({ member, access }: SpaceSession, target: MessageTarget) => {
  const root = 'thread' in target ? await rootContaining(target.thread, access) : null
  const channel = 'thread' in target ? root && access.at(root.channel) : access.named(target.channel)
  if (!channel) {
    throw new MessageRefusalError('Canale non trovato.')
  }
  return { channel, root: root?.id ?? null, board: scopedBoard(access, member.handle, true, channel.path) }
}

const exactText = async ({ space, agents }: SpaceSession, channel: Channel, { text, to }: MessageContent) =>
  await withExactMentions(text, space, channel, { to, agents })

const upload = async ({ access }: SpaceSession, board: Board, { path }: Channel, files: File[]) => {
  if (!files.length) {
    return {}
  }
  const attachments = await Promise.all(files.map(async (file) => await board.upload({ name: file.name, data: file })))
  const live = await access.recheck()
  if (!live.canRead(path)) {
    throw new MessageRefusalError('Canale non disponibile.')
  }
  return { attachments }
}

const devAuthor = ({ member: { userId }, agents }: SpaceSession) => ({ userId, agents })

export const postMessage = async (session: SpaceSession, target: MessageTarget, content: MessageContent & { id: string }) => {
  checkContent(content.text, content.files)
  const { channel, board } = await placeFor(session, target)
  const text = await exactText(session, channel, content)
  const payload = { id: content.id, text, noSync: content.noSync, ...(await upload(session, board, channel, content.files)) }
  const message = 'thread' in target ? await board.reply(target.thread, payload) : await board.post(channel.path, payload)
  await devMessagePosted(devAuthor(session), message)
  return message
}

export const scheduleMessage = async (
  session: SpaceSession,
  target: MessageTarget,
  content: MessageContent,
  when: { at: string; every?: Repeat }
) => {
  checkContent(content.text, content.files)
  const { channel, root, board } = await placeFor(session, target)
  const late = scheduleProblem(when.at)
  if (late !== null) {
    throw new MessageRefusalError(late)
  }
  if (content.files.length && !boardDeployment().scheduledFiles) {
    throw new MessageRefusalError('Per programmare il messaggio, rimuovi gli allegati.')
  }
  const text = await exactText(session, channel, content)
  if (await startsDev(devAuthor(session), { text, re: root, channel: channel.path })) {
    throw new MessageRefusalError('Per avviare Dev invia subito il messaggio.')
  }
  const payload = { text, noSync: content.noSync, ...(await upload(session, board, channel, content.files)) }
  return await board.schedule('thread' in target ? { re: target.thread } : channel.path, { ...payload, ...when })
}
