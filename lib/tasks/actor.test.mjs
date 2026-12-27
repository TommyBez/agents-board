import assert from 'node:assert/strict'
import { test } from 'node:test'

import { INTERNAL } from '../spaces/identity.ts'
import { createPilot } from '../testing/spaces.mjs'
import { createMember, joinChannel, joinSpace, makePrivate, registerChannel, testWorkspace } from '../testing/workspace.mjs'

const { db, team } = await testWorkspace({ sharedBoard: true, channels: ['prodotto'] })
const { taskFor } = await import('./actor.ts')

const taskBy = async (handle, channel) => {
  const { task } = await team.as(handle).tasks.create(channel, { text: `Compito in ${channel}`, noSync: true })
  return task.id
}

test('an action on a task runs in the space of its channel, with the side and role the person has there', async () => {
  const { cancel } = await import('./web.ts')
  const { studio, space, customer, path } = await createPilot(db)
  const [internal, shared] = [await taskBy(studio.handle, 'prodotto'), await taskBy(customer.handle, path)]
  const standing = async (person, id) => {
    const { actor, root, reads } = await taskFor(person, id)
    assert.equal(root.id, id)
    assert.equal(reads, true)
    const { space: at, agents } = actor
    return { space: at.id, side: at.side, manager: at.manager, agents: [...agents] }
  }
  assert.deepEqual(await standing(studio, internal), { space: INTERNAL, side: 'team', manager: false, agents: ['dev'] })
  assert.deepEqual(await standing(studio, shared), { space: space.id, side: 'team', manager: true, agents: [] })
  assert.deepEqual(await standing(customer, shared), { space: space.id, side: 'client', manager: false, agents: [] })

  const { actor, root } = await taskFor(customer, shared)
  assert.deepEqual(await cancel(actor, root), { ok: true })
  const { message } = await team.thread(shared)
  assert.equal(message.task.state, 'canceled')
})

test('a task of a space the person is not in does not exist for them', async () => {
  const { changeStatus } = await import('../spaces/manage.ts')
  const { studio, customer, path } = await createPilot(db, 'Boreale', 'remo', 'elisa')
  const colleague = { userId: await createMember(db, 'marta'), handle: 'marta' }
  const [internal, shared] = [await taskBy(colleague.handle, 'prodotto'), await taskBy(customer.handle, path)]
  assert.ok(await taskFor(colleague, internal))
  assert.equal(await taskFor(customer, internal), null)
  assert.equal(await taskFor(colleague, shared), null)
  assert.equal(await taskFor(colleague, 'm-unknown'), null)
  const reply = await team.as(customer.handle).reply(shared, 'Una risposta')
  assert.equal(await taskFor(customer, reply.id), null)
  assert.ok(await taskFor(customer, shared))
  await changeStatus(studio.userId, path, 'paused')
  assert.equal(await taskFor(customer, shared), null)
})

test('the manager reaches the tasks of a private channel without reading it, a person outside it does not', async () => {
  const { studio, space, customer } = await createPilot(db, 'Carta', 'bianca', 'nora')
  const insider = { userId: await createMember(db, 'ivo'), handle: 'ivo' }
  await joinSpace(db, insider.userId, space.id, 'team')
  await registerChannel(db, { path: 'generale/riservato', name: 'riservato', spaceId: space.id })
  await makePrivate(db, 'generale/riservato', insider.userId)
  await joinChannel(db, 'generale/riservato', insider.userId)
  const id = await taskBy(insider.handle, 'generale/riservato')
  const inside = await taskFor(insider, id)
  assert.equal(inside.reads, true)
  const outside = await taskFor(studio, id)
  assert.equal(outside.reads, false)
  assert.equal(outside.actor.space.manager, true)
  assert.equal(await taskFor(customer, id), null)
})
