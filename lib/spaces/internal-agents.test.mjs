import assert from 'node:assert/strict'
import { test } from 'node:test'

import { DEV_PROFILE } from '../agents.ts'
import { addClient, addColleague, createPilot } from '../testing/spaces.mjs'
import { createMember, reinstate, suspend, testWorkspace } from '../testing/workspace.mjs'
import { INTERNAL } from './identity.ts'
import { agentsFor, giversOf, levelsIn, setLevel } from './internal-agents.ts'

const { db } = await testWorkspace({ sharedBoard: true })
const { changeStatus, removeMember } = await import('./manage.ts')

const { studio, space, customer, path } = await createPilot(db)
const luca = await addColleague(db, space, 'luca')
const outsider = { userId: await createMember(db, 'mara'), handle: 'mara' }

const givers = async (spaceId) => {
  const people = await giversOf(db, DEV_PROFILE, spaceId)
  return people.map(({ handle }) => handle).toSorted()
}

const mayAsk = async ({ userId }, spaceId) => {
  const agents = await agentsFor(db, userId, spaceId)
  return agents.has(DEV_PROFILE)
}

test('each level lets exactly its people give work, in that space only', async () => {
  const everyone = [studio, luca, customer, outsider]
  const allowed = {
    disabled: [],
    administrator: [studio.handle],
    team: [studio.handle, luca.handle],
    everyone: [studio.handle, customer.handle, luca.handle],
  }
  await Array.fromAsync(Object.entries(allowed), async ([level, expected]) => {
    await setLevel(db, space.id, DEV_PROFILE, level)
    assert.deepEqual(await givers(space.id), expected, level)
    const asking = await Promise.all(everyone.map(async (person) => await mayAsk(person, space.id)))
    assert.deepEqual(
      everyone.filter((_, index) => asking[index]).map(({ handle }) => handle),
      everyone.map(({ handle }) => handle).filter((handle) => expected.includes(handle)),
      level
    )
    assert.deepEqual(await givers(INTERNAL), [studio.handle])
  })
})

test('suspension, removal and a paused space take the right away', async () => {
  await setLevel(db, space.id, DEV_PROFILE, 'everyone')
  await suspend(db, luca.userId)
  assert.equal(await mayAsk(luca, space.id), false)
  await reinstate(db, luca.userId)
  assert.equal(await mayAsk(luca, space.id), true)
  await removeMember(studio.userId, path, luca.userId)
  assert.deepEqual(await givers(space.id), [studio.handle, customer.handle])
  await changeStatus(studio.userId, path, 'paused')
  assert.deepEqual(await givers(space.id), [])
  await changeStatus(studio.userId, path, 'active')
  assert.deepEqual(await givers(space.id), [studio.handle, customer.handle])
})

test('a new space starts with its agents disabled', async () => {
  const boreale = await createPilot(db, 'Boreale', 'remo', 'elisa')
  await addClient(db, boreale.space, 'nora')
  assert.deepEqual([...(await levelsIn(db, boreale.space.id))], [[DEV_PROFILE, 'disabled']])
  assert.deepEqual(await givers(boreale.space.id), [])
  assert.deepEqual([...(await levelsIn(db, INTERNAL))], [[DEV_PROFILE, 'administrator']])
})
