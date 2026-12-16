import assert from 'node:assert/strict'
import { test } from 'node:test'
import { testWorkspace } from '../testing/workspace.mjs'

const { team, skip } = await testWorkspace({ sharedBoard: true })

test('Board allows explicit channel grants, two scoped profiles and an idempotent native assignment', { skip }, async () => {
  const channel = 's-aurora-r'
  const other = 's-second-r'
  const can = { '*': [], [channel]: ['read', 'post', 'react', 'label'] }
  const delegate = team.as('atlante', { can })
  const reviewer = team.as('revisione', { can })
  const reader = team.as('ospite', { can: { '*': [], [channel]: ['read'] } })
  const note = await reviewer.post(channel, { text: 'Example draft', noSync: true })
  const outsider = team.as('other')
  const hidden = await outsider.post(other, { text: 'Different client', noSync: true })
  const internal = await team.as('internal').post('generale', { text: 'Internal only' })

  assert.deepEqual(
    (await delegate.channels()).channels.map((row) => row.path),
    [channel],
  )
  assert.equal((await reader.thread(note.id)).message.text, 'Example draft')
  const otherActor = (await outsider.me()).actor
  assert.ok((await team.actors()).actors.some((entry) => entry.id === otherActor))
  assert.ok(!(await delegate.actors()).actors.some((entry) => entry.id === otherActor))
  for (const id of [hidden.id, internal.id]) await assert.rejects(() => delegate.thread(id), { status: 404 })
  await assert.rejects(() => reader.post(channel, { text: 'Read only' }), { status: 403 })
  for (const path of [other, 'future-channel']) await assert.rejects(() => delegate.post(path, { text: 'Out of scope' }), { status: 403 })

  const request = { id: 'release-notes-24', text: 'Review the draft', for: (await reviewer.me()).actor, noSync: true }
  const { task } = await delegate.tasks.create(channel, request)
  assert.equal((await delegate.tasks.create(channel, request)).task.id, task.id)
  const claim = await reviewer.tasks.claim(task.id)
  await claim.complete('Edits ready')
  assert.equal((await delegate.thread(task.id)).message.task.state, 'completed')
})
