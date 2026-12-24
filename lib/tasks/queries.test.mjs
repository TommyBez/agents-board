import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createMember, registerChannel, sessionOf, testWorkspace } from '../testing/workspace.mjs'

const { db } = await testWorkspace({ sharedBoard: true })
await registerChannel(db, { path: 'generale/0a1b2c3d', name: 'cantiere' })

const step = (key, project) => ({ key, text: `Compito ${key}`, project, priority: 'normal', due: '', needs: [], assignee: null })

test('a task list reads the tasks of a channel or of a project', async () => {
  const { planTasks } = await import('./web.ts')
  const { taskList } = await import('./queries.ts')
  const session = await sessionOf({ userId: await createMember(db, 'teo'), handle: 'teo', isAdmin: false })
  const steps = ['a', 'b', 'c', 'd', 'e'].map((key) => step(key, key < 'd' ? 'Aurora' : 'Borea'))
  await planTasks({ channel: 'cantiere', clientId: 'plan-cantiere', steps }, session)
  const all = await taskList(session, { channel: session.access.named('cantiere') })
  assert.deepEqual(
    all.items.map(({ text }) => text).toSorted(),
    steps.map(({ text }) => text)
  )
  assert.deepEqual(new Set(all.items.map(({ channel }) => channel)), new Set(['cantiere']))
  assert.equal(all.next, null)
  const aurora = await taskList(session, { project: 'Aurora' })
  assert.deepEqual(aurora.items.map(({ text }) => text).toSorted(), ['Compito a', 'Compito b', 'Compito c'])
  assert.equal(aurora.channelRequired, undefined)
})

test('a task list across more channels than one Board grant asks for a channel instead of failing', async () => {
  const { taskList } = await import('./queries.ts')
  const member = { userId: await createMember(db, 'ugo'), handle: 'ugo', isAdmin: false }
  await Promise.all(
    Array.from({ length: 180 }, async (_, i) => {
      const name = `practice-archive-client-${i}`
      await registerChannel(db, { path: name, name })
    })
  )
  const session = await sessionOf(member)
  assert.deepEqual(await taskList(session, {}), { items: [], next: null, channelRequired: true })
  const channel = await taskList(session, { channel: session.access.named('cantiere') })
  assert.equal(channel.items.length, 5)
  assert.equal(channel.channelRequired, undefined)
})
