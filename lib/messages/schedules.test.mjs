import assert from 'node:assert/strict'
import { test } from 'node:test'

import { channelAccess, INTERNAL_SCOPE } from '../channels/visibility.ts'
import { createMember, testWorkspace } from '../testing/workspace.mjs'

const { db, team } = await testWorkspace({ channels: ['delivery'], sharedBoard: true })

const later = (hours) => new Date(Date.now() + hours * 3_600_000).toISOString()

test('own schedules are listed by next send, with mentions as handles and without the canceled ones', async () => {
  const { listSchedules } = await import('./schedules.ts')
  const { scheduleMessage } = await import('./send.ts')
  const member = { userId: await createMember(db, 'nora'), handle: 'nora', isAdmin: false }
  const colleague = { userId: await createMember(db, 'carla'), handle: 'carla', isAdmin: false }
  const schedule = async (person, text, hours) =>
    await scheduleMessage(person, { channel: 'delivery' }, { text, files: [] }, { at: later(hours) })
  const last = await schedule(member, 'Ultimo giro con @carla', 48)
  const first = await schedule(member, 'Primo promemoria', 2)
  const canceled = await schedule(member, 'Annullato', 24)
  await schedule(colleague, 'Di qualcun altro', 1)
  const cancellation = await team.as('nora').cancelSchedule(canceled.id)
  assert.equal(cancellation.canceled, true)
  assert.match(last.text, /@\[/u)
  const access = await channelAccess(db, member.userId, INTERNAL_SCOPE)
  const rows = await listSchedules(access, member.handle)
  assert.deepEqual(
    rows.map(({ id, text, channel, thread, everyMs, files }) => ({ id, text, channel, thread, everyMs, files })),
    [
      { id: first.id, text: 'Primo promemoria', channel: 'delivery', thread: null, everyMs: null, files: 0 },
      { id: last.id, text: 'Ultimo giro con @carla', channel: 'delivery', thread: null, everyMs: null, files: 0 },
    ]
  )
  assert.ok(rows[0].next < rows[1].next)
})
