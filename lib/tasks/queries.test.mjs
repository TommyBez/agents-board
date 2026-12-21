import assert from 'node:assert/strict'
import { test } from 'node:test'

import { channelAccess, INTERNAL_SCOPE, registerInternalChannels } from '../channels/visibility.ts'
import { createMember, testWorkspace } from '../testing/workspace.mjs'

const { db } = await testWorkspace({ channels: ['cantiere'], sharedBoard: true })

const step = (key, project) => ({ key, text: `Compito ${key}`, project, priority: 'normal', due: '', needs: [], assignee: null })

test('a task list reads the tasks of a channel or of a project', async () => {
  const { planTasks } = await import('./web.ts')
  const { taskList } = await import('./queries.ts')
  const member = { userId: await createMember(db, 'teo'), handle: 'teo', isAdmin: false }
  const steps = ['a', 'b', 'c', 'd', 'e'].map((key) => step(key, key < 'd' ? 'Aurora' : 'Borea'))
  await planTasks({ channel: 'cantiere', clientId: 'plan-cantiere', steps }, member)
  const access = await channelAccess(db, member.userId, INTERNAL_SCOPE)
  const all = await taskList(member, access, { channel: 'cantiere' })
  assert.deepEqual(
    all.items.map(({ text }) => text).toSorted(),
    steps.map(({ text }) => text)
  )
  assert.equal(all.next, null)
  const aurora = await taskList(member, access, { project: 'Aurora' })
  assert.deepEqual(aurora.items.map(({ text }) => text).toSorted(), ['Compito a', 'Compito b', 'Compito c'])
  assert.equal(aurora.channelRequired, undefined)
})

test('a task list across more channels than one Board grant asks for a channel instead of failing', async () => {
  const { taskList } = await import('./queries.ts')
  const member = { userId: await createMember(db, 'ugo'), handle: 'ugo', isAdmin: false }
  await registerInternalChannels(
    db,
    Array.from({ length: 180 }, (_, i) => `practice-archive-client-${i}`)
  )
  const access = await channelAccess(db, member.userId, INTERNAL_SCOPE)
  assert.deepEqual(await taskList(member, access, {}), { items: [], next: null, channelRequired: true })
  const channel = await taskList(member, access, { channel: 'cantiere' })
  assert.equal(channel.items.length, 5)
  assert.equal(channel.channelRequired, undefined)
})
