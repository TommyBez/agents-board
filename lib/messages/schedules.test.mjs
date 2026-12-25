import assert from 'node:assert/strict'
import { test } from 'node:test'

import { pluck } from '../testing/pluck.mjs'
import { testWorkspace } from '../testing/workspace.mjs'

const { team, person, accessOf } = await testWorkspace({ channels: ['delivery'], sharedBoard: true })
const { listSchedules } = await import('./schedules.ts')
const { scheduleMessage } = await import('./send.ts')

const schedule = async (author, text, hours) => {
  const at = new Date(Date.now() + hours * 3_600_000).toISOString()
  return await scheduleMessage(author, { channel: 'delivery' }, { text, files: [] }, { at })
}

test('own schedules are listed by next send, with mentions as handles and without the canceled ones', async () => {
  const member = await person('nora')
  const colleague = await person('carla')
  const last = await schedule(member, 'Ultimo giro con @carla', 48)
  const first = await schedule(member, 'Primo promemoria', 2)
  const { id } = await schedule(member, 'Annullato', 24)
  await schedule(colleague, 'Di qualcun altro', 1)
  assert.partialDeepStrictEqual(await team.as('nora').cancelSchedule(id), { canceled: true })
  assert.match(last.text, /@\[/u)
  const rows = await listSchedules(await accessOf(member), member.handle)
  assert.deepEqual(pluck(rows, 'id'), [first.id, last.id])
  assert.deepEqual(pluck(rows, 'text'), ['Primo promemoria', 'Ultimo giro con @carla'])
  for (const row of rows) {
    assert.partialDeepStrictEqual(row, { channel: 'delivery', thread: null, everyMs: null, files: 0 })
  }
  assert.ok(rows[0].next < rows[1].next)
})
