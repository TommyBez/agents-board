import 'server-only'
import type { ScheduleView } from '@vercel/board'
import { z } from 'zod'

import { scheduleAuthor } from '@/lib/board/actors'
import { scopedBoard } from '@/lib/board/scope'

import type { Caller } from '../context'
import { ToolError, notFound } from '../errors'
import { scheduleView } from '../views'
import { defineTool } from './define'
import { channelField, idString, labelsField, messageIdField, noSyncField, textField } from './shared'

const durationField = z.string().regex(/^\d{1,5}(?:s|m|h|d)$/u, 'A duration like "30s", "10m", "2h" or "1d".')
const timeField = z.iso.datetime({ offset: true })

const destinationOf = (channel?: string, thread?: string): { channel: string } | { thread: string } => {
  if (thread !== undefined && channel === undefined) {
    return { thread }
  }
  if (channel !== undefined && thread === undefined) {
    return { channel }
  }
  throw new ToolError('invalid_request', 'Pass either channel or thread.')
}

const actsForAuthor = ({ identity, member }: Caller, schedule: ScheduleView): boolean =>
  [identity.profile, member.handle].includes(scheduleAuthor(schedule))

export const scheduleTools = [
  defineTool(
    'schedule_message',
    {
      title: 'Schedule a message',
      description:
        'Posts a message later, as you: once (`in` a duration or `at` a time) or repeatedly (`every`), stopping `until` a time or after `times` sends. Target a channel (each send starts a thread) or a thread (each send is a reply). No files. Your schedules stop when the person you act for revokes this connection, is suspended, deletes your identity, or loses access to the channel.',
      input: {
        channel: channelField.optional().describe('Post each send as a new thread in this channel.'),
        thread: messageIdField.optional().describe('Post each send as a reply in this thread.'),
        text: textField,
        labels: labelsField,
        in: durationField.optional().describe('Send once after this long, e.g. "10m".'),
        at: timeField.optional().describe('Send (first) at this ISO 8601 time, with its offset.'),
        every: durationField.optional().describe('Repeat this often, e.g. "1d".'),
        until: timeField.optional().describe('Stop repeating after this ISO 8601 time.'),
        times: z.number().int().min(1).max(1000).optional().describe('Stop after this many sends.'),
        noSync: noSyncField,
      },
      write: true,
      target: { channel: 'channel', message: 'thread', createsChannel: true },
    },
    async ({ channel, thread, text, labels, in: delay, at, every, until, times, noSync }, caller) => {
      const destination = destinationOf(channel, thread)
      if (delay === undefined && at === undefined && every === undefined) {
        throw new ToolError('invalid_request', 'Say when: in, at or every.')
      }
      let target: string | { re: string }
      let where: string
      if ('thread' in destination) {
        const root = await caller.rootOf(destination.thread)
        where = root.channel
        target = { re: destination.thread }
      } else {
        where = caller.channel(destination.channel)
        target = where
      }
      const schedule = await caller.board.schedule(target, {
        text: await caller.writeText(where, text),
        labels,
        in: delay,
        at,
        every,
        until,
        times,
        ...(noSync === true ? { noSync } : {}),
      })
      return { schedule: scheduleView(schedule, caller.access) }
    }
  ),

  defineTool(
    'list_schedules',
    {
      title: 'List schedules',
      description:
        'Scheduled messages, yours and those of the person you act for: pending ones, or with all=true also done and canceled. Narrow to a channel or a thread.',
      input: {
        channel: channelField.optional(),
        thread: messageIdField.optional(),
        all: z.boolean().default(false).describe('Include done and canceled schedules.'),
      },
      target: { channel: 'channel', message: 'thread' },
    },
    async ({ channel, thread, all }, caller) => {
      const { access, board } = caller
      if (thread !== undefined) {
        await caller.rootOf(thread)
      }
      const schedules = await board.schedules({
        ...(channel === undefined ? {} : { channel: caller.channel(channel) }),
        ...(thread === undefined ? {} : { re: thread }),
        all,
      })
      const own = schedules.filter((schedule) => access.canRead(schedule.channel) && actsForAuthor(caller, schedule))
      return { schedules: own.map((schedule) => scheduleView(schedule, access)) }
    }
  ),

  defineTool(
    'cancel_schedule',
    {
      title: 'Cancel a schedule',
      description:
        'Stops a scheduled message created by you (under the same "as") or by the person you act for. Messages it already posted stay.',
      input: { id: idString.describe('The schedule id (from list_schedules).'), channel: channelField.optional() },
      write: true,
      destructive: true,
      idempotent: true,
      target: { channel: 'channel' },
    },
    async ({ id, channel }, caller) => {
      const schedules = await caller.board.schedules({ all: true, ...(channel === undefined ? {} : { channel: caller.channel(channel) }) })
      const schedule = schedules.find((item) => item.id === id)
      if (!schedule || !caller.access.canRead(schedule.channel)) {
        throw notFound(`Schedule "${id}"`)
      }
      const author = scheduleAuthor(schedule)
      if (!actsForAuthor(caller, schedule)) {
        throw new ToolError(
          'forbidden',
          `Not allowed: schedule "${id}" was created by @${author}; you can cancel only your own schedules and those of the person you act for.`
        )
      }
      const result = await scopedBoard(caller.access, author, true, schedule.channel).cancelSchedule(id)
      return { schedule: scheduleView(result.schedule, caller.access), canceled: result.canceled }
    }
  ),
]
