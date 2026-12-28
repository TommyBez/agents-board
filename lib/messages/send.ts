import 'server-only'
import type { Board, ScheduleView } from '@vercel/board'

import { boardDeployment } from '@/lib/board/connection'
import { asBoardError } from '@/lib/board/errors'
import { MAX_TEXT } from '@/lib/board/limits'
import { mentionsAsHandles } from '@/lib/board/mention-text'
import { scopedBoard } from '@/lib/board/scope'
import { rootContaining } from '@/lib/board/threads'
import type { Channel } from '@/lib/channels/visibility'
import { isFuture } from '@/lib/dates'
import { devMessagePosted, startsDev } from '@/lib/dev-agent/app'
import { idempotentMessageId } from '@/lib/inputs'
import { withExactMentions } from '@/lib/spaces/directory'
import type { SpaceSession } from '@/lib/spaces/session'

import { fileProblem } from './attachments'
import { MessageRefusalError } from './refusal'
import { scheduleProblem } from './repeats'
import type { Repeat } from './repeats'
import { ownSchedules } from './schedules'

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
  return { channel, root, board: scopedBoard(access, member.handle, true, channel.path) }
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
  const { channel, root, board } = await placeFor(session, target)
  const text = await exactText(session, channel, content)
  const payload = { id: content.id, text, noSync: content.noSync, ...(await upload(session, board, channel, content.files)) }
  const message = 'thread' in target ? await board.reply(target.thread, payload) : await board.post(channel.path, payload)
  await devMessagePosted(devAuthor(session), message, root)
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
  if (await startsDev(devAuthor(session), text, root)) {
    throw new MessageRefusalError('Per avviare Dev invia subito il messaggio.')
  }
  const payload = { text, noSync: content.noSync, ...(await upload(session, board, channel, content.files)) }
  return await board.schedule('thread' in target ? { re: target.thread } : channel.path, { ...payload, ...when })
}

type ScheduleChange = { now: true } | { now: false; text: string; at: string; every?: Repeat | 'keep' }

const deliveryMissing = (error: unknown, next: string) => asBoardError(error)?.code === 'post_not_found' && isFuture(next)

export const changeSchedule = async (session: SpaceSession, id: string, next: string, change: ScheduleChange) => {
  const { member, access } = session
  const own = await ownSchedules(access, member.handle)
  const original = own.find((item) => item.id === id)
  if (!original || original.next !== next || !isFuture(next)) {
    throw new MessageRefusalError('Invio già eseguito o modificato.')
  }
  const target = original.re === null ? { channel: access.at(original.channel).name } : { thread: original.re }
  const { channel, root, board } = await placeFor(session, target)
  const destination = original.re === null ? channel.path : { re: original.re }
  const payload = {
    text: original.text,
    noSync: original.noSync,
    labels: original.labels,
    attachments: original.attachments.map((file) => file.id),
  }
  if (change.now) {
    const { canceled, schedule } = await board.cancelSchedule(id)
    if (!canceled || schedule.sent !== original.sent) {
      throw new MessageRefusalError('Invio già eseguito. Verifica le ripetizioni.')
    }
    const immediate = { ...payload, id: idempotentMessageId(member.userId, original.id) }
    let message
    try {
      message = original.re === null ? await board.post(channel.path, immediate) : await board.reply(original.re, immediate)
    } catch (error) {
      try {
        message = await board.posted(immediate.id)
      } catch (lookupError) {
        if (deliveryMissing(lookupError, next)) {
          await board.schedule(destination, { ...payload, at: next, ...remaining(original) })
        }
        throw error
      }
    }
    await devMessagePosted(devAuthor(session), message, root)
    return
  }
  checkContent(change.text, [])
  const late = scheduleProblem(change.at)
  if (late !== null) {
    throw new MessageRefusalError(late)
  }
  const text =
    change.text === mentionsAsHandles(original.text) ? original.text : await exactText(session, channel, { text: change.text, files: [] })
  if (await startsDev(devAuthor(session), text, root)) {
    throw new MessageRefusalError('Per avviare Dev invia subito il messaggio.')
  }
  const replacement = await board.schedule(destination, { ...payload, text, at: change.at, ...repetition(original, change.every) })
  try {
    const { canceled, schedule } = await board.cancelSchedule(id)
    if (!canceled || schedule.sent !== original.sent) {
      throw new MessageRefusalError('Invio già eseguito. Verifica le ripetizioni.')
    }
  } catch (error) {
    await board.cancelSchedule(replacement.id)
    throw error
  }
}

const remaining = (schedule: ScheduleView) => ({
  every: schedule.every === null ? undefined : `${schedule.every / 1000}s`,
  times: schedule.times === null ? undefined : schedule.times - schedule.sent,
  until: schedule.until ?? undefined,
})

const repetition = (original: ScheduleView, every: Repeat | 'keep' | undefined) => {
  if (every === undefined) {
    return {}
  }
  const limits = remaining(original)
  return every === 'keep' ? limits : { ...limits, every }
}
