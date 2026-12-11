import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pendingTaskDispatches } from '../dev-agent/records.ts'
import { createMember, testWorkspace } from '../testing/workspace.mjs'

const { db, team, skip } = await testWorkspace()

test('retrying a Dev task requires the original instructions and a native reservation', { skip }, async (t) => {
  const { retryTaskWork } = await import('./commands.ts')
  const member = { userId: await createMember(db, 'anna'), handle: 'anna', isAdmin: true }
  const admin = team.as(member.handle)
  const channel = 'planning'
  const labels = { assegnato: 'dev' }
  const other = await team.as('mara').post(channel, 'Instructions from another member')
  const { task: promoted } = await admin.tasks.create({ re: other.id }, {})
  await admin.label(promoted.id, { set: labels })
  assert.equal(await retryTaskWork((await team.thread(promoted.id)).message, member), false)
  assert.deepEqual(await pendingTaskDispatches(db, channel), [])

  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 204 }))
  for (const state of ['ready', 'failed']) {
    const { task: root } = await admin.tasks.create(channel, { text: state, labels })
    if (state === 'failed') {
      const claim = await admin.tasks.claim(root.id)
      await claim.fail('Please retry')
    }
    const before = (await team.thread(root.id)).message
    assert.equal(before.task.state, state)
    assert.equal(await retryTaskWork(before, member), true)
    const { message } = await team.thread(root.id)
    assert.equal(message.task.for, `${root.task.owner}+dev`)
    const dispatch = (await pendingTaskDispatches(db, channel)).find((record) => record.threadId === root.id)
    assert.equal(dispatch.taskEpoch, message.task.epoch)
  }
})
