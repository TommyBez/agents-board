import assert from 'node:assert/strict'
import { test } from 'node:test'

import { failureWording } from '../action-errors.ts'
import { pendingTaskDispatches } from '../dev-agent/records.ts'
import { INTERNAL } from '../spaces/identity.ts'
import { channelPathOf, createAdministrator, createMember, sessionOf, testWorkspace, INTERNO } from '../testing/workspace.mjs'

const { db, team } = await testWorkspace({ channels: ['delivery', 'planning'] })

const person = async (handle) => ({ userId: await createMember(db, handle), handle })

const rootOf = async (id) => {
  const { message } = await team.thread(id)
  return message
}

const { taskFor } = await import('./actor.ts')

const onTask = async (member, id, change, ...input) => {
  const { actor, root } = await taskFor(member, id)
  return await change(actor, root, ...input)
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

test('a thread written by someone else can be given to Dev by whoever may give it work', async (t) => {
  const { convertToTask, retry } = await import('./web.ts')
  const administrator = await createAdministrator(db, 'anna')
  const colleague = await person('mara')
  const channel = 'planning'
  t.mock.method(globalThis, 'fetch', async () => await Promise.resolve(new Response(null, { status: 204 })))
  const waiting = async (id) => {
    const dispatches = await pendingTaskDispatches(db, channel)
    return dispatches.filter((record) => record.threadId === id).map(({ adminUserId, taskEpoch }) => ({ adminUserId, taskEpoch }))
  }

  const { id } = await team.as(colleague.handle).post(channel, 'Correggi il refuso nella pagina di accesso')
  await assert.rejects(onTask(colleague, id, convertToTask, { assignee: 'dev', expected: '' }), { code: 'dev_takes_no_work' })
  assert.deepEqual(await waiting(id), [])
  const converted = await onTask(administrator, id, convertToTask, { assignee: 'dev', expected: '' })
  assert.deepEqual(converted, { ok: true, id })
  const { task } = await rootOf(id)
  assert.equal(task.for, `${task.owner}+dev`)
  assert.deepEqual(await waiting(id), [{ adminUserId: administrator.userId, taskEpoch: task.epoch }])
  await assert.rejects(onTask(colleague, id, retry), { code: 'dev_takes_no_work' })
  assert.deepEqual(await onTask(administrator, id, retry), { ok: true })
})

test('retrying a task that Dev has only as a label reserves it natively', async (t) => {
  const { retry } = await import('./web.ts')
  const administrator = await createAdministrator(db, 'ada')
  const channel = 'planning'
  t.mock.method(globalThis, 'fetch', async () => await Promise.resolve(new Response(null, { status: 204 })))
  await Array.fromAsync(['ready', 'failed'], async (state) => {
    const { task: root } = await team.as(administrator.handle).tasks.create(channel, { text: state, labels: { assegnato: 'dev' } })
    if (state === 'failed') {
      const claim = await team.as(administrator.handle).tasks.claim(root.id)
      await claim.fail('Please retry')
    }
    const before = await rootOf(root.id)
    assert.equal(before.task.state, state)
    const retried = await onTask(administrator, root.id, retry)
    assert.equal(retried.ok, true)
    const message = await rootOf(root.id)
    assert.equal(message.task.for, `${root.task.owner}+dev`)
    const dispatches = await pendingTaskDispatches(db, channel)
    const dispatch = dispatches.find((record) => record.threadId === root.id)
    assert.equal(dispatch.taskEpoch, message.task.epoch)
  })
})

test('a web plan becomes a single idempotent dependency graph with metadata, human claims and outcomes', async () => {
  const { assign, planTasks, workOnTask } = await import('./web.ts')
  const { taskPage } = await import('./queries.ts')
  const listTasks = async (channel, viewer) => {
    const { items } = await taskPage(await sessionOf(viewer), { channel: { path: channel } })
    return items
  }
  const author = await person('sara')
  const worker = await person('carlo')
  const base = { project: 'Aurora', priority: 'high', due: '2027-01-03', expected: '', needs: [], assignee: worker.handle }
  const input = {
    channel: 'delivery',
    clientId: 'plan-delivery',
    steps: [
      { ...base, key: 'design', text: 'Design the header' },
      { ...base, key: 'copy', text: 'Italian copy' },
      { ...base, key: 'review', text: 'Final review', needs: ['design', 'copy'], assignee: author.handle },
    ],
  }
  const { id } = await planTasks(input, await sessionOf(author))
  assert.ok(id)
  const repeated = await planTasks(input, await sessionOf(author))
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
    return await succeeds(onTask(viewer, taskId, workOnTask, { id: taskId, action, text, epoch: epoch ?? root.task.epoch }))
  }
  assert.equal(await work(design.id, 'claim', { viewer: author }), false)
  assert.equal(await work(design.id, 'claim'), true)
  assert.equal(await work(design.id, 'renew'), true)
  assert.equal(await work(design.id, 'release', { viewer: author }), false)
  assert.equal(await work(design.id, 'release'), true)
  assert.equal(await work(design.id, 'claim'), true)
  assert.equal(await work(design.id, 'complete', { text: 'old tab', epoch: 1 }), false)
  assert.equal(await work(design.id, 'question', { text: 'Quale logo?' }), true)
  const blockedDesign = await listed(design.id)
  assert.equal(blockedDesign.blocked.reason, 'Quale logo?')
  assert.equal(await work(design.id, 'unblock'), false)
  assert.equal(await work(design.id, 'unblock', { viewer: author }), true)
  assert.equal(await work(design.id, 'complete', { text: 'Logo approvato' }), true)
  const waitingReview = await rootOf(review.id)
  assert.equal(waitingReview.task.state, 'waiting')
  const assignment = await onTask(author, copy.id, assign, { assignee: 'sara', expected: worker.handle })
  assert.equal(assignment.ok, true)
  const reassignedCopy = await listed(copy.id)
  assert.equal(reassignedCopy.assignee.handle, 'sara')
  assert.equal(await work(copy.id, 'complete', { viewer: author }), true)
  const readyReview = await rootOf(review.id)
  assert.equal(readyReview.task.state, 'ready')
})

test('thread promotion preserves the original and a private plan cannot assign outsiders, skip errors or wake Dev', async () => {
  const { planTasks, convertToTask } = await import('./web.ts')
  const { openChannel } = await import('../channels/manage.ts')
  const { taskPage } = await import('./queries.ts')
  const listTasks = async (channel, viewer) => {
    const { items } = await taskPage(await sessionOf(viewer), { channel: { path: channel } })
    return items
  }
  const member = await person('luisa')
  await createMember(db, 'bruno')
  const channel = 'restricted-plan'
  const {
    channel: { path },
  } = await openChannel(INTERNO, channel, { userId: member.userId, isPrivate: true })
  const session = await sessionOf(member)
  const step = { project: '', priority: 'normal', due: '', needs: [], assignee: null, key: 'work', text: 'First task', expected: '' }
  const plan = async (patch) =>
    await succeeds(planTasks({ channel, steps: [step, { ...step, key: 'other', ...patch }], clientId: 'create-42' }, session))
  await Array.fromAsync([{ assignee: 'bruno' }, { assignee: 'dev' }, { due: '2027-02-31' }, { needs: ['unknown'] }], async (patch) => {
    assert.equal(await plan(patch), false)
  })
  assert.deepEqual(await listTasks(path, member), [])
  const message = await team.as('luisa').post(path, 'Decisione')
  await team.as('luisa').reply(message.id, 'Proseguiamo')
  assert.equal(await succeeds(onTask(member, message.id, convertToTask, { assignee: 'bruno', expected: '' })), false)
  const conversion = await onTask(member, message.id, convertToTask, { assignee: 'luisa', expected: '' })
  assert.equal(conversion.id, message.id)
  const [converted] = await listTasks(path, member)
  assert.equal(converted.replies, 1)
  assert.equal(converted.assignee.handle, 'luisa')
  assert.equal(await succeeds(onTask(member, message.id, convertToTask, { assignee: null, expected: '' })), false)
})

test('a web plan for a channel that does not exist is refused without opening it', async () => {
  const { planTasks } = await import('./web.ts')
  const member = await person('piera')
  const session = await sessionOf(member)
  const step = { project: '', priority: 'normal', due: '', needs: [], assignee: null, key: 'work', text: 'First task', expected: '' }
  assert.equal(await succeeds(planTasks({ channel: 'never-opened', steps: [step], clientId: 'create-43' }, session)), false)
  const { access } = await sessionOf(member)
  assert.equal(access.named('never-opened'), undefined)
  assert.equal(await channelPathOf(db, INTERNAL, 'never-opened'), undefined)
})
