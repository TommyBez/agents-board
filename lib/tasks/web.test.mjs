import assert from 'node:assert/strict'
import { test } from 'node:test'

import { channelAccess, INTERNAL_SCOPE } from '../channels/visibility.ts'
import { pendingTaskDispatches } from '../dev-agent/records.ts'
import { failureWording } from '../refusals.ts'
import { createMember, testWorkspace } from '../testing/workspace.mjs'

const { db, team } = await testWorkspace({ channels: ['delivery'] })

const person = async (handle) => ({ userId: await createMember(db, handle), handle, isAdmin: false })

const rootOf = async (id) => {
  const { message } = await team.thread(id)
  return message
}

const succeeds = async (promise) => {
  try {
    const { ok } = await promise
    return ok
  } catch (error) {
    if (!failureWording(error)) {
      throw error
    }
    return false
  }
}

test('retrying a Dev task requires the original instructions and a native reservation', async (t) => {
  const { retryTask } = await import('./commands.ts')
  const { done, memberActor } = await import('./web.ts')
  const member = { userId: await createMember(db, 'anna'), handle: 'anna', isAdmin: true }
  const retry = async (root) => await done(retryTask(memberActor(member), root))
  const admin = team.as(member.handle)
  const channel = 'planning'
  const labels = { assegnato: 'dev' }
  const other = await team.as('mara').post(channel, 'Instructions from another member')
  const { task: promoted } = await admin.tasks.create({ re: other.id }, {})
  await admin.label(promoted.id, { set: labels })
  assert.equal(await succeeds(retry(await rootOf(promoted.id))), false)
  assert.deepEqual(await pendingTaskDispatches(db, channel), [])

  t.mock.method(globalThis, 'fetch', async () => await Promise.resolve(new Response(null, { status: 204 })))
  await Array.fromAsync(['ready', 'failed'], async (state) => {
    const { task: root } = await admin.tasks.create(channel, { text: state, labels })
    if (state === 'failed') {
      const claim = await admin.tasks.claim(root.id)
      await claim.fail('Please retry')
    }
    const before = await rootOf(root.id)
    assert.equal(before.task.state, state)
    const retried = await retry(before)
    assert.equal(retried.ok, true)
    const message = await rootOf(root.id)
    assert.equal(message.task.for, `${root.task.owner}+dev`)
    const dispatches = await pendingTaskDispatches(db, channel)
    const dispatch = dispatches.find((record) => record.threadId === root.id)
    assert.equal(dispatch.taskEpoch, message.task.epoch)
  })
})

test('a web plan becomes a single idempotent dependency graph with metadata, human claims and outcomes', async () => {
  const { assignTask } = await import('./commands.ts')
  const { done, memberActor, planTasks, workOnTask } = await import('./web.ts')
  const { taskPage } = await import('./queries.ts')
  const listTasks = async (channel, viewer) => {
    const { items } = await taskPage(viewer, await channelAccess(db, viewer.userId, INTERNAL_SCOPE), { channel })
    return items
  }
  const author = await person('sara')
  const worker = await person('carlo')
  const base = { project: 'Aurora', priority: 'high', due: '2027-01-03', needs: [], assignee: worker.handle }
  const input = {
    channel: 'delivery',
    clientId: 'plan-delivery',
    steps: [
      { ...base, key: 'design', text: 'Design the header' },
      { ...base, key: 'copy', text: 'Italian copy' },
      { ...base, key: 'review', text: 'Final review', needs: ['design', 'copy'], assignee: author.handle },
    ],
  }
  const { id } = await planTasks(input, author)
  assert.ok(id)
  const repeated = await planTasks(input, author)
  assert.equal(repeated.id, id)
  const tasks = async () => await listTasks(input.channel, worker)
  const rows = await tasks()
  assert.equal(rows.length, 3)
  const [design, copy, review] = input.steps.map((step) => rows.find((row) => row.text === step.text))
  assert.equal(design.project, 'Aurora')
  assert.equal(design.priority, 'high')
  assert.equal(design.due, base.due)
  assert.equal(design.can.claim, true)
  assert.equal(review.state, 'waiting')
  assert.deepEqual(new Set(review.needs), new Set([design.id, copy.id]))
  const listed = async (taskId) => {
    const current = await tasks()
    return current.find((row) => row.id === taskId)
  }
  const work = async (taskId, action, { viewer = worker, text = '', epoch } = {}) => {
    const root = await rootOf(taskId)
    return await succeeds(workOnTask(memberActor(viewer), root, { id: taskId, action, text, epoch: epoch ?? root.task.epoch }))
  }
  assert.equal(await work(design.id, 'claim', { viewer: author }), false)
  assert.equal(await work(design.id, 'claim'), true)
  assert.equal(await work(design.id, 'renew'), true)
  assert.equal(await work(design.id, 'release', { viewer: author }), false)
  assert.equal(await work(design.id, 'release'), true)
  assert.equal(await work(design.id, 'claim'), true)
  assert.equal(await work(design.id, 'complete', { text: 'old tab', epoch: 1 }), false)
  assert.equal(await work(design.id, 'block', { text: 'Quale logo?' }), true)
  const blockedDesign = await listed(design.id)
  assert.equal(blockedDesign.blocked.reason, 'Quale logo?')
  assert.equal(await work(design.id, 'unblock'), false)
  assert.equal(await work(design.id, 'unblock', { viewer: author }), true)
  assert.equal(await work(design.id, 'complete', { text: 'Logo approvato' }), true)
  const waitingReview = await rootOf(review.id)
  assert.equal(waitingReview.task.state, 'waiting')
  const assignment = await done(assignTask(memberActor(author), await rootOf(copy.id), 'sara', worker.handle))
  assert.equal(assignment.ok, true)
  const reassignedCopy = await listed(copy.id)
  assert.equal(reassignedCopy.assignee.handle, 'sara')
  assert.equal(await work(copy.id, 'complete', { viewer: author }), true)
  const readyReview = await rootOf(review.id)
  assert.equal(readyReview.task.state, 'ready')
})

test('thread promotion preserves the original and a private plan cannot assign outsiders, skip errors or wake Dev', async () => {
  const { planTasks, convertToTask } = await import('./web.ts')
  const { openChannel } = await import('../channels/directory.ts')
  const { taskPage } = await import('./queries.ts')
  const listTasks = async (channel, viewer) => {
    const { items } = await taskPage(viewer, await channelAccess(db, viewer.userId, INTERNAL_SCOPE), { channel })
    return items
  }
  const member = await person('luisa')
  await createMember(db, 'bruno')
  const channel = 'restricted-plan'
  await openChannel(team.as(member.handle), channel, member.userId, true)
  const step = { project: '', priority: 'normal', due: '', needs: [], assignee: null, key: 'work', text: 'First task' }
  const plan = async (patch) =>
    await succeeds(planTasks({ channel, steps: [step, { ...step, key: 'other', ...patch }], clientId: 'create-42' }, member))
  await Array.fromAsync([{ assignee: 'bruno' }, { assignee: 'dev' }, { due: '2027-02-31' }, { needs: ['unknown'] }], async (patch) => {
    assert.equal(await plan(patch), false)
  })
  assert.deepEqual(await listTasks(channel, member), [])
  const message = await team.as('luisa').post(channel, 'Decisione')
  await team.as('luisa').reply(message.id, 'Proseguiamo')
  assert.equal(await succeeds(convertToTask({ id: message.id, assignee: 'bruno' }, member)), false)
  const conversion = await convertToTask({ id: message.id, assignee: 'luisa' }, member)
  assert.equal(conversion.id, message.id)
  const [converted] = await listTasks(channel, member)
  assert.equal(converted.replies, 1)
  assert.equal(converted.assignee.handle, 'luisa')
  assert.equal(await succeeds(convertToTask({ id: message.id, assignee: null }, member)), false)
})

test('a web plan for a channel that does not exist is refused without opening it', async () => {
  const { planTasks } = await import('./web.ts')
  const member = await person('piera')
  const step = { project: '', priority: 'normal', due: '', needs: [], assignee: null, key: 'work', text: 'First task' }
  assert.equal(await succeeds(planTasks({ channel: 'never-opened', steps: [step], clientId: 'create-43' }, member)), false)
  const access = await channelAccess(db, member.userId, INTERNAL_SCOPE)
  assert.equal(access.canRead('never-opened'), false)
  const { channels } = await team.channels()
  assert.equal(
    channels.some(({ path }) => path === 'never-opened'),
    false
  )
})
