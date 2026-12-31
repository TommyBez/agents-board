import assert from 'node:assert/strict'
import { test } from 'node:test'

import { INTERNAL } from '../spaces/identity.ts'
import { setLevel } from '../spaces/internal-agents.ts'
import { addClient, addColleague, connectIn, createPilot } from '../testing/spaces.mjs'
import { createMember, INTERNAL_SPACE, testWorkspace } from '../testing/workspace.mjs'
import { DEFAULT_FIELDS } from './labels.ts'

const { db, team } = await testWorkspace({ channels: ['product'] })
const { taskFor } = await import('./actor.ts')
const { askForDecision, assignTask, cancelTask, claimTask, permissionsOn, retryTask, setFields, unblockTask } =
  await import('./commands.ts')

const taskBy = async (handle, channel, options) => {
  const { task } = await team.as(handle).tasks.create(channel, { text: 'Review the draft', noSync: true, ...options })
  return task.id
}

const run = async (person, id, change, ...input) => {
  const { actor, root } = await taskFor(person, id)
  return await change(actor, root, ...input)
}

const rootOf = async (id) => {
  const { message } = await team.thread(id)
  return message
}

const reservedFor = async (id) => {
  const { task } = await rootOf(id)
  return task.for?.split('+').at(-1) ?? null
}

const ask = async (handle, id) => {
  const { epoch, token } = await team.as(handle).tasks.claim(id)
  await team.as(handle).tasks.held(id, { epoch, token }).block('Which section?', { kind: 'needs_input' })
}

const failed = async (handle, id) => {
  const claim = await team.as(handle).tasks.claim(id)
  await claim.fail('Unable to continue')
}

const refusal = async (call, name, args) => {
  const { error } = await call(name, args)
  return error?.code
}

test('a client edits, cancels and unblocks only what they or their agents created', async () => {
  const { space, customer, path } = await createPilot(db)
  const guest = await addClient(db, space, 'bruno')
  const { call, handle } = await connectIn(db, space, customer, 'atlas')
  const urgent = { ...DEFAULT_FIELDS, priority: 'urgent' }

  await Array.fromAsync([customer.handle, handle], async (author) => {
    const id = await taskBy(author, path)
    await assert.rejects(run(guest, id, setFields, urgent, DEFAULT_FIELDS), { code: 'task_not_owned' })
    await assert.rejects(run(guest, id, assignTask, 'admin'), { code: 'task_not_owned' })
    await run(customer, id, setFields, urgent, DEFAULT_FIELDS)
    await ask('admin', id)
    await assert.rejects(run(guest, id, unblockTask), { code: 'task_not_owned' })
    await run(customer, id, unblockTask)
    await assert.rejects(run(guest, id, cancelTask, 'No longer needed'), { code: 'task_not_owned' })
    await run(customer, id, cancelTask, 'No longer needed')
    const { labels, task } = await rootOf(id)
    assert.equal(labels.priority, 'urgent')
    assert.equal(task.state, 'canceled')
  })

  const [mine, theirs] = [await taskBy(customer.handle, path), await taskBy(guest.handle, path)]
  await ask('admin', mine)
  await ask('admin', theirs)
  assert.equal(await refusal(call, 'unblock_task', { id: theirs, epoch: 1 }), 'task_not_owned')
  assert.equal(await refusal(call, 'cancel_task', { id: theirs, reason: 'No longer needed' }), 'task_not_owned')
  assert.equal(await refusal(call, 'set_task_needs', { id: theirs, needs: [] }), 'task_not_owned')
  const { task: resumed } = await call('unblock_task', { id: mine, epoch: 1 })
  assert.equal(resumed.task.state, 'ready')
  const { task: canceled } = await call('cancel_task', { id: mine, reason: 'No longer needed' })
  assert.equal(canceled.task.state, 'canceled')
})

test('a Team person reassigns every task they read, to anyone who reads the channel', async () => {
  const { space, customer, path } = await createPilot(db, 'Northern', 'remo', 'elisa')
  const colleague = await addColleague(db, space, 'luca')
  const guest = await addClient(db, space, 'nora')
  const { call } = await connectIn(db, space, colleague, 'review')
  const id = await taskBy(customer.handle, path)
  await run(colleague, id, assignTask, guest.handle)
  assert.equal(await reservedFor(id), guest.handle)
  const { task } = await call('assign_task', { id, assignTo: 'remo' })
  assert.equal(task.task.assignee, 'remo')
  await assert.rejects(run(colleague, id, cancelTask, 'No longer needed'), { code: 'task_not_owned' })
})

test('an agent assigns only to the Team side, whoever it acts for', async () => {
  const { studio, space, customer, path } = await createPilot(db, 'Paper', 'bianca', 'sara')
  const reviewer = await connectIn(db, space, studio, 'review')
  const atlas = await connectIn(db, space, customer, 'atlas')
  const request = { channel: 'general', text: 'Reread', expectedResult: 'Two notes' }
  await Array.fromAsync([reviewer, atlas], async ({ call, handle }) => {
    const create = { ...request, idempotencyKey: handle }
    await Array.fromAsync([customer.handle, atlas.handle], async (assignTo) => {
      assert.equal(await refusal(call, 'create_task', { ...create, assignTo }), 'invalid_assignee')
    })
    const { task } = await call('create_task', { ...create, assignTo: reviewer.handle })
    assert.equal(task.task.assignee, reviewer.handle)
    assert.equal(await refusal(call, 'assign_task', { id: task.id, assignTo: customer.handle }), 'invalid_assignee')
    const { task: moved } = await call('assign_task', { id: task.id, assignTo: studio.handle })
    assert.equal(moved.task.assignee, studio.handle)
    const { people } = await call('list_people')
    assert.deepEqual(
      people.filter(({ acceptsAssignments }) => acceptsAssignments).map((person) => person.handle),
      [studio.handle]
    )
  })
  const id = await taskBy(customer.handle, path)
  await run(customer, id, assignTask, atlas.handle)
  assert.equal(await reservedFor(id), atlas.handle)
})

test('a client never takes a task without an assignee, the Team does', async () => {
  const { studio, space, customer, path } = await createPilot(db, 'Delta', 'dario', 'livia')
  const atlas = await connectIn(db, space, customer, 'atlas')
  const reviewer = await connectIn(db, space, studio, 'review')
  const { id: request } = await team.as(studio.handle).post(path, 'Who will reread the guide?')
  await Array.fromAsync([{ channel: 'general', text: 'Reread the guide' }, { thread: request }], async (source) => {
    assert.equal(await refusal(atlas.call, 'create_task', { ...source, claim: true }), 'task_assigned')
  })
  const id = await taskBy(customer.handle, path)
  await assert.rejects(run(customer, id, claimTask, 60), { code: 'task_assigned' })
  assert.equal(await refusal(atlas.call, 'claim_task', { id }), 'task_assigned')
  const { claimed, reason } = await atlas.call('claim_task', { channel: 'general' })
  assert.deepEqual({ claimed, reason }, { claimed: false, reason: 'none_for_you' })
  const { tasks } = await atlas.call('list_tasks', { compact: true })
  assert.equal(tasks.length, 1)
  assert.ok(!tasks[0].availableActions.includes('claim_task'))
  const taken = await reviewer.call('claim_task', { channel: 'general' })
  assert.equal(taken.task.id, id)
  await reviewer.call('release_task', { id, epoch: taken.claim.epoch })
  await run(customer, id, assignTask, customer.handle)
  const { epoch } = await run(customer, id, claimTask, 60)
  assert.equal(epoch, taken.claim.epoch + 1)
})

test('whoever took a task without an assignee asks for a decision, and only their person asks again', async () => {
  const { space, customer, path } = await createPilot(db, 'Shore', 'lino', 'lara')
  const colleague = await addColleague(db, space, 'mirko')
  const other = await addColleague(db, space, 'sonia')
  const { call } = await connectIn(db, space, colleague, 'review')
  const id = await taskBy(customer.handle, path)
  const { claim } = await call('claim_task', { id })
  const proposal = { id, side: 'client', question: 'Include the prices?', consequence: 'The client will read them.' }
  const { task, decision } = await call('request_decision', { ...proposal, epoch: claim.epoch })
  assert.equal(decision.version, 1)
  const again = {
    epoch: task.task.epoch,
    question: 'Include only the totals?',
    consequence: 'The client will read them.',
    side: 'client',
    replaces: 1,
  }
  await assert.rejects(run(other, id, askForDecision, again), { code: 'decision_stale' })
  const { decision: renewed } = await run(colleague, id, askForDecision, again)
  assert.equal(renewed.version, 2)
})

test('the agent of whoever may give Dev work cannot assign it a task or edit one, and reopens a failed one without assignee', async () => {
  await setLevel(db, INTERNAL, 'dev', 'team')
  const { studio } = await createPilot(db, 'Echo', 'admin-echo', 'client-echo')
  const { call, handle } = await connectIn(db, INTERNAL_SPACE, studio, 'agenda')
  const channel = 'product'
  assert.equal(await refusal(call, 'create_task', { channel, text: 'Fix the typo', assignTo: 'dev' }), 'dev_task')
  const id = await taskBy(handle, channel)
  assert.equal(await refusal(call, 'assign_task', { id, assignTo: 'dev' }), 'dev_task')
  await run(studio, id, assignTask, 'dev')
  assert.equal(await reservedFor(id), 'dev')
  assert.equal(await refusal(call, 'edit_message', { id, text: 'Fix the title too' }), 'dev_task')
  await failed('dev', id)
  const { root } = await call('read_thread', { id })
  assert.ok(root.availableActions.includes('reopen_task'))
  const { task: reopened } = await call('reopen_task', { id })
  assert.deepEqual([reopened.task.state, reopened.task.assignee], ['ready', null])
  const { task } = await call('cancel_task', { id, reason: 'No longer needed' })
  assert.equal(task.task.state, 'canceled')
})

test('nobody gives Dev work where it does not take any', async () => {
  const { studio, customer, path } = await createPilot(db, 'Lighthouse', 'fabio', 'flavia')
  const id = await taskBy(customer.handle, path)
  await assert.rejects(run(studio, id, assignTask, 'dev'), { code: 'dev_takes_no_work' })
  const colleague = { userId: await createMember(db, 'marta'), handle: 'marta' }
  const internal = await taskBy(colleague.handle, 'product')
  await setLevel(db, INTERNAL, 'dev', 'team')
  await run(studio, internal, assignTask, 'dev')
  await setLevel(db, INTERNAL, 'dev', 'administrator')
  await assert.rejects(run(colleague, internal, retryTask), { code: 'dev_takes_no_work' })
  const other = await taskBy(colleague.handle, 'product')
  await assert.rejects(run(colleague, other, assignTask, 'dev'), { code: 'dev_takes_no_work' })
})

test('the same person has the same rights in Internal and in a client space with the same side and role', async () => {
  const { studio, space, path } = await createPilot(db, 'Gem', 'gaia', 'greta')
  const colleague = await addColleague(db, space, 'pietro')
  const other = await addColleague(db, space, 'olga')
  const lead = { userId: await createMember(db, 'lea', { manager: true }), handle: 'lea' }
  const [inside, shared] = [await connectIn(db, INTERNAL_SPACE, colleague, 'drafts'), await connectIn(db, space, colleague, 'drafts')]
  const holds = [
    async () => {},
    async (id) => {
      await ask(other.handle, id)
    },
    async (id) => {
      await failed(other.handle, id)
    },
  ]
  const rightsIn = async (channel, manager, agent) => {
    const standings = [
      [manager, other.handle],
      [colleague, other.handle],
      [colleague, colleague.handle],
      [colleague, agent],
    ]
    return await Array.fromAsync(
      standings,
      async ([person, author]) =>
        await Array.fromAsync(holds, async (hold) => {
          const id = await taskBy(author, channel)
          await hold(id)
          return await run(person, id, permissionsOn)
        })
    )
  }
  const manager = { userId: studio.userId, handle: studio.handle }
  assert.deepEqual(await rightsIn('product', lead, inside.handle), await rightsIn(path, manager, shared.handle))
})
