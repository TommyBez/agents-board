import assert from 'node:assert/strict'
import { test } from 'node:test'
import { failureWording } from '../action-errors.ts'
import { pendingTaskDispatches } from '../dev-agent/records.ts'
import { createMember, testWorkspace } from '../testing/workspace.mjs'
import { channelAccess, INTERNAL_SCOPE } from '../channels/visibility.ts'

const { db, team } = await testWorkspace({ channels: ['delivery'] })

const acted = (promise) =>
  promise.catch((error) => {
    const wording = failureWording(error)
    if (!wording) throw error
    return { ok: false, error: wording }
  })

test('retrying a Dev task requires the original instructions and a native reservation', async (t) => {
  const { retry } = await import('./web.ts')
  const member = { userId: await createMember(db, 'anna'), handle: 'anna', isAdmin: true }
  const admin = team.as(member.handle)
  const channel = 'planning'
  const labels = { assegnato: 'dev' }
  const other = await team.as('mara').post(channel, 'Instructions from another member')
  const { task: promoted } = await admin.tasks.create({ re: other.id }, {})
  await admin.label(promoted.id, { set: labels })
  assert.equal((await acted(retry((await team.thread(promoted.id)).message, member))).ok, false)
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
    assert.equal((await retry(before, member)).ok, true)
    const { message } = await team.thread(root.id)
    assert.equal(message.task.for, `${root.task.owner}+dev`)
    const dispatch = (await pendingTaskDispatches(db, channel)).find((record) => record.threadId === root.id)
    assert.equal(dispatch.taskEpoch, message.task.epoch)
  }
})

test('a web plan becomes a single idempotent dependency graph with metadata, human claims and outcomes', async () => {
  const { assign, planTasks, workOnTask } = await import('./web.ts')
  const { taskPage } = await import('./queries.ts')
  const listTasks = async (channel, viewer) => (await taskPage(viewer, await channelAccess(db, viewer.userId, INTERNAL_SCOPE), { channel })).items
  const person = async (handle) => ({ userId: await createMember(db, handle), handle, isAdmin: false })
  const author = await person('sara')
  const worker = await person('carlo')
  const base = { project: 'Aurora', priority: 'high', due: '2027-01-03', needs: [], assignee: worker.handle }
  const input = {
    channel: 'delivery', clientId: 'plan-delivery',
    steps: [
      { ...base, key: 'design', text: 'Design the header' },
      { ...base, key: 'copy', text: 'Italian copy' },
      { ...base, key: 'review', text: 'Final review', needs: ['design', 'copy'], assignee: author.handle },
    ],
  }
  const { id } = await planTasks(input, author)
  assert.ok(id)
  assert.equal((await planTasks(input, author)).id, id)
  const tasks = () => listTasks(input.channel, worker)
  const rows = await tasks()
  assert.equal(rows.length, 3)
  const [design, copy, review] = input.steps.map((step) => rows.find((row) => row.text === step.text))
  assert.equal(design.project, 'Aurora')
  assert.equal(design.priority, 'high')
  assert.equal(design.due, base.due)
  assert.equal(design.can.claim, true)
  assert.equal(review.state, 'waiting')
  assert.deepEqual(new Set(review.needs), new Set([design.id, copy.id]))
  const read = async (id) => (await team.thread(id)).message
  const work = async (id, action, viewer = worker, text = '', epoch) => {
    const root = await read(id)
    return acted(workOnTask(root, viewer, { id, action, text, epoch: epoch ?? root.task.epoch }))
  }
  assert.equal((await work(design.id, 'claim', author)).ok, false)
  assert.equal((await work(design.id, 'claim')).ok, true)
  assert.equal((await work(design.id, 'renew')).ok, true)
  assert.equal((await work(design.id, 'release', author)).ok, false)
  assert.equal((await work(design.id, 'release')).ok, true)
  assert.equal((await work(design.id, 'claim')).ok, true)
  assert.equal((await work(design.id, 'complete', worker, 'old tab', 1)).ok, false)
  assert.equal((await work(design.id, 'block', worker, 'Quale logo?')).ok, true)
  assert.equal((await tasks()).find((task) => task.id === design.id).blocked.reason, 'Quale logo?')
  assert.equal((await work(design.id, 'unblock')).ok, false)
  assert.equal((await work(design.id, 'unblock', author)).ok, true)
  assert.equal((await work(design.id, 'complete', worker, 'Logo approvato')).ok, true)
  assert.equal((await read(review.id)).task.state, 'waiting')
  assert.equal((await assign(await read(copy.id), { assignee: 'sara', expected: worker.handle }, author)).ok, true)
  assert.equal((await tasks()).find((task) => task.id === copy.id).assignee.handle, 'sara')
  assert.equal((await work(copy.id, 'complete', author)).ok, true)
  assert.equal((await read(review.id)).task.state, 'ready')
})

test('thread promotion preserves the original and a private plan cannot assign outsiders, skip errors or wake Dev', async () => {
  const { planTasks, convertToTask } = await import('./web.ts')
  const { openChannel } = await import('../channels/directory.ts')
  const { taskPage } = await import('./queries.ts')
  const listTasks = async (channel, viewer) => (await taskPage(viewer, await channelAccess(db, viewer.userId, INTERNAL_SCOPE), { channel })).items
  const member = { userId: await createMember(db, 'luisa'), handle: 'luisa', isAdmin: false }
  await createMember(db, 'bruno')
  const channel = 'restricted-plan'
  await openChannel(team.as(member.handle), channel, member.userId, true)
  const step = { project: '', priority: 'normal', due: '', needs: [], assignee: null, key: 'work', text: 'First task' }
  const plan = (patch) => acted(planTasks({ channel, steps: [step, { ...step, key: 'other', ...patch }], clientId: 'create-42' }, member))
  for (const patch of [{ assignee: 'bruno' }, { assignee: 'dev' }, { due: '2027-02-31' }, { needs: ['unknown'] }]) {
    assert.equal((await plan(patch)).ok, false)
  }
  assert.equal((await listTasks(channel, member)).length, 0)
  const message = await team.as('luisa').post(channel, 'Decisione')
  await team.as('luisa').reply(message.id, 'Proseguiamo')
  assert.equal((await acted(convertToTask({ id: message.id, assignee: 'bruno' }, member))).ok, false)
  assert.equal((await convertToTask({ id: message.id, assignee: 'luisa' }, member)).id, message.id)
  const [converted] = await listTasks(channel, member)
  assert.equal(converted.replies, 1)
  assert.equal(converted.assignee.handle, 'luisa')
  assert.equal((await acted(convertToTask({ id: message.id, assignee: null }, member))).ok, false)
})

test('a web plan for a channel that does not exist is refused without opening it', async () => {
  const { planTasks } = await import('./web.ts')
  const member = { userId: await createMember(db, 'piera'), handle: 'piera', isAdmin: false }
  const step = { project: '', priority: 'normal', due: '', needs: [], assignee: null, key: 'work', text: 'First task' }
  assert.equal((await acted(planTasks({ channel: 'never-opened', steps: [step], clientId: 'create-43' }, member))).ok, false)
  const access = await channelAccess(db, member.userId, INTERNAL_SCOPE)
  assert.equal(access.canRead('never-opened'), false)
  assert.equal((await team.channels()).channels.some(({ path }) => path === 'never-opened'), false)
})
