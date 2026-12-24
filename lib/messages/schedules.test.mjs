import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createMember, registerChannel, sessionOf, testWorkspace } from '../testing/workspace.mjs'

const { db, team } = await testWorkspace({ sharedBoard: true })
await registerChannel(db, { path: 'generale/0a1b2c3d', name: 'delivery' })

const later = (hours) => new Date(Date.now() + hours * 3_600_000).toISOString()

const enter = async (handle) => await sessionOf({ userId: await createMember(db, handle), handle, isAdmin: false })

test('own schedules are listed by next send, with mentions as handles and without the canceled ones', async () => {
  const { listSchedules } = await import('./schedules.ts')
  const { scheduleMessage } = await import('./send.ts')
  const session = await enter('nora')
  const colleague = await enter('carla')
  const schedule = async (person, text, hours) =>
    await scheduleMessage(person, { channel: 'delivery' }, { text, files: [] }, { at: later(hours) })
  const last = await schedule(session, 'Ultimo giro con @carla', 48)
  const first = await schedule(session, 'Primo promemoria', 2)
  const canceled = await schedule(session, 'Annullato', 24)
  await schedule(colleague, 'Di qualcun altro', 1)
  const cancellation = await team.as('nora').cancelSchedule(canceled.id)
  assert.equal(cancellation.canceled, true)
  assert.match(last.text, /@\[/u)
  const rows = await listSchedules(session)
  assert.deepEqual(
    rows.map(({ id, text, channel, thread, everyMs, files }) => ({ id, text, channel, thread, everyMs, files })),
    [
      { id: first.id, text: 'Primo promemoria', channel: 'delivery', thread: null, everyMs: null, files: 0 },
      { id: last.id, text: 'Ultimo giro con @carla', channel: 'delivery', thread: null, everyMs: null, files: 0 },
    ]
  )
  assert.ok(rows[0].next < rows[1].next)
})
