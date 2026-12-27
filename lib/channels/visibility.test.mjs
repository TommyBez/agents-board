import assert from 'node:assert/strict'
import { test } from 'node:test'

import { INTERNAL } from '../spaces/identity.ts'
import { createPilot } from '../testing/spaces.mjs'
import {
  archiveChannel,
  channelPathOf,
  createMember,
  deleteAccount,
  joinChannel,
  leaveChannel,
  testWorkspace,
  INTERNO,
} from '../testing/workspace.mjs'
import { channelAccess, readableChannel } from './visibility.ts'

const { db } = await testWorkspace()

const open = async (space, name, by) => {
  const { openChannel } = await import('./manage.ts')
  const opening = await openChannel(space, name, by)
  assert.equal(opening.ok, true)
  return opening.channel
}

const names = ({ channels }) => channels.map(({ name }) => name)

test('a private channel keeps its owner account, so it never turns public', async () => {
  const owner = await createMember(db, 'owner')
  const colleague = await createMember(db, 'colleague')
  const { path } = await open(INTERNO, 'segreto', { userId: owner, isPrivate: true })
  await assert.rejects(deleteAccount(db, owner))
  assert.equal(await readableChannel(db, path, colleague, { organizationId: INTERNAL }), null)
  assert.deepEqual(await readableChannel(db, path, owner, { organizationId: INTERNAL }), {
    path,
    name: 'segreto',
    isPrivate: true,
    space: INTERNAL,
  })
})

test('a new space has #generale from the draft on', async () => {
  const { createSpace } = await import('../spaces/manage.ts')
  const { membership } = await import('../spaces/access.ts')
  const { publicChannels } = await import('./visibility.ts')
  const manager = await createMember(db, 'manager')
  const path = await createSpace({ userId: manager, isAdmin: true }, 'Cobalto', 'Bozze', '')
  const space = await membership(db, manager, path)
  assert.equal(space.status, 'draft')
  assert.equal(await channelPathOf(db, space.id, 'generale'), path)
  assert.deepEqual(await publicChannels(db, space.id), ['generale'])
  assert.equal(await readableChannel(db, path, manager, { organizationId: space.id }), null)
})

test('two spaces open a channel with the same name, and each person reads only theirs', async () => {
  const aurora = await createPilot(db)
  const boreale = await createPilot(db, 'Boreale', 'mario', 'alba')
  const first = await open(aurora.space, 'testi', { userId: aurora.customer.userId, isPrivate: false })
  const second = await open(boreale.space, 'testi', { userId: boreale.customer.userId, isPrivate: false })
  assert.notEqual(first.path, second.path)
  const read = await channelAccess(db, aurora.customer.userId, { organizationId: aurora.space.id })
  assert.deepEqual(names(read), ['generale', 'testi'])
  assert.deepEqual(read.named('testi'), { path: first.path, name: 'testi', isPrivate: false, space: aurora.path })
  assert.deepEqual(read.at(first.path), read.named('testi'))
  assert.deepEqual([...read.allowed].toSorted(), [aurora.path, first.path].toSorted())
  assert.equal(read.canRead(second.path), false)
  assert.throws(() => read.at(second.path))
  const elsewhere = await channelAccess(db, aurora.customer.userId, { organizationId: boreale.space.id })
  assert.deepEqual(elsewhere.channels, [])
  assert.equal(await readableChannel(db, second.path, aurora.customer.userId, { organizationId: boreale.space.id }), null)
})

test('reading the access again only narrows it', async () => {
  const reader = await createMember(db, 'reader')
  const kept = await open(INTERNO, 'resta', { userId: reader, isPrivate: true })
  const left = await open(INTERNO, 'lasciato', { userId: reader, isPrivate: true })
  const closed = await open(INTERNO, 'chiuso', { userId: reader, isPrivate: false })
  const before = await channelAccess(db, reader, { organizationId: INTERNAL })
  assert.deepEqual(names(before), ['chiuso', 'generale', 'lasciato', 'resta'])
  await leaveChannel(db, left.path, reader)
  await archiveChannel(db, closed.path)
  await open(INTERNO, 'nuovo', { userId: reader, isPrivate: false })
  const after = await before.recheck()
  assert.deepEqual(names(after), ['generale', 'resta'])
  await joinChannel(db, left.path, reader)
  assert.deepEqual(names(await after.recheck()), ['generale', 'resta'])
  assert.equal(after.canRead(kept.path), true)
})
