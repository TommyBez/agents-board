import assert from 'node:assert/strict'
import { test } from 'node:test'

import { registerInternalChannels } from '../channels/visibility.ts'
import { pluck } from '../testing/pluck.mjs'
import { MANY_CHANNELS, testWorkspace } from '../testing/workspace.mjs'

const { db, person, accessOf } = await testWorkspace({ channels: ['cantiere'], sharedBoard: true })
const { taskList } = await import('./queries.ts')
const { planTasks } = await import('./web.ts')

const step = (key, project) => ({ key, text: `Compito ${key}`, project, priority: 'normal', due: '', needs: [], assignee: null })

test('a task list reads the tasks of a channel or of a project', async () => {
  const member = await person('teo')
  const steps = ['a', 'b', 'c', 'd', 'e'].map((key) => step(key, key < 'd' ? 'Aurora' : 'Borea'))
  await planTasks({ channel: 'cantiere', clientId: 'plan-cantiere', steps }, member)
  const access = await accessOf(member)
  const all = await taskList(member, access, { channel: 'cantiere' })
  assert.deepEqual(pluck(all.items, 'text').toSorted(), pluck(steps, 'text'))
  assert.equal(all.next, null)
  const aurora = await taskList(member, access, { project: 'Aurora' })
  assert.deepEqual(pluck(aurora.items, 'text').toSorted(), ['Compito a', 'Compito b', 'Compito c'])
  assert.equal(aurora.channelRequired, undefined)
})

test('a task list across more channels than one Board grant asks for a channel instead of failing', async () => {
  const member = await person('ugo')
  await registerInternalChannels(db, MANY_CHANNELS)
  const access = await accessOf(member)
  assert.deepEqual(await taskList(member, access, {}), { items: [], next: null, channelRequired: true })
  const { items, channelRequired } = await taskList(member, access, { channel: 'cantiere' })
  assert.equal(items.length, 5)
  assert.equal(channelRequired, undefined)
})
