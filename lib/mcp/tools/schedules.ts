import 'server-only'
import type { ScheduleView } from '@vercel/board'
import { z } from 'zod'

import { scheduleAuthor } from '@/lib/board/actors'
import { mentionsAsHandles } from '@/lib/board/mention-text'

import { demand, notFound } from '../errors'
import { defineTool } from './define'
import { channelField, idString, labelsField, messageIdField, noSyncField, textField } from './shared'

const durationField = z.string().regex(/^\d{1,5}(?:s|m|h|d)$/u, 'A duration like "30s", "10m", "2h" or "1d".')
const timeField = z.iso.datetime({ offset: true })

const scheduleView = (schedule: ScheduleView) => ({
  id: schedule.id,
  channel: schedule.channel,
  thread: schedule.re,
  text: mentionsAsHandles(schedule.text),
  state: schedule.state,
  next: schedule.next,
  every: schedule.every,
  until: schedule.until,
  times: schedule.times,
  sent: schedule.sent,
  by: scheduleAuthor(schedule),
})

export const scheduleTools = {
  schedule_message: defineTool({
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
    message: 'thread',
    createsChannel: true,
    run: async ({ channel, thread, text, labels, in: delay, at, every, until, times, noSync }, caller) => {
      const destination = channel ?? thread
      demand(
        destination !== undefined && (channel === undefined || thread === undefined),
        'invalid_request',
        'Pass either channel or thread.'
      )
      demand((delay ?? at ?? every) !== undefined, 'invalid_request', 'Say when: in, at or every.')
      const where = channel === undefined ? await caller.rootOf(destination) : { channel: caller.channel(channel) }
      const schedule = await caller.board.schedule(channel ?? { re: destination }, {
        text: await caller.writeText(where.channel, text),
        labels,
        in: delay,
        at,
        every,
        until,
        times,
        noSync: noSync === true ? true : undefined,
      })
      return { schedule: scheduleView(schedule) }
    },
  }),

  list_schedules: defineTool({
    title: 'List schedules',
    description:
      'Scheduled messages in the channels you can read: pending ones, or with all=true also done and canceled. Narrow to a channel or a thread.',
    input: {
      channel: channelField.optional(),
      thread: messageIdField.optional(),
      all: z.boolean().default(false).describe('Include done and canceled schedules.'),
    },
    message: 'thread',
    run: async ({ channel, thread, all }, caller) => {
      if (thread !== undefined) {
        await caller.rootOf(thread)
      }
      const schedules = await caller.board.schedules({ channel: caller.channel(channel), re: thread, all })
      return { schedules: schedules.filter((schedule) => caller.access.canRead(schedule.channel)).map(scheduleView) }
    },
  }),

  cancel_schedule: defineTool({
    title: 'Cancel a schedule',
    description: 'Stops a scheduled message you created under this identity (the same "as"). Messages it already posted stay.',
    input: { id: idString.describe('The schedule id (from list_schedules).'), channel: channelField.optional() },
    message: null,
    write: true,
    destructive: true,
    idempotent: true,
    run: async ({ id, channel }, caller) => {
      const schedules = await caller.board.schedules({ all: true, channel: caller.channel(channel) })
      const schedule = schedules.find((item) => item.id === id)
      demand(schedule && caller.access.canRead(schedule.channel), 'not_found', notFound(`Schedule "${id}"`))
      const author = scheduleAuthor(schedule)
      demand(
        author === caller.profile,
        'forbidden',
        `Not allowed: schedule "${id}" was created by @${author}; you can cancel only the schedules your own identity created.`
      )
      const result = await caller.board.cancelSchedule(id)
      return { schedule: scheduleView(result.schedule), canceled: result.canceled }
    },
  }),
}
