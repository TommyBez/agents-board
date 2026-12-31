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
  INTERNAL_SPACE,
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
  const { path } = await open(INTERNAL_SPACE, 'secret', { userId: owner, isPrivate: true })
  await assert.rejects(deleteAccount(db, owner))
  assert.equal(await readableChannel(db, path, colleague, { organizationId: INTERNAL }), null)
  assert.deepEqual(await readableChannel(db, path, owner, { organizationId: INTERNAL }), {
    path,
    name: 'secret',
    isPrivate: true,
    space: INTERNAL,
  })
})

test('a new space has #general from the draft on', async () => {
  const { createSpace } = await import('../spaces/manage.ts')
  const { membership } = await import('../spaces/access.ts')
  const { publicChannels } = await import('./visibility.ts')
  const manager = await createMember(db, 'manager')
  const path = await createSpace({ userId: manager, isAdmin: true }, 'Cobalt', 'Drafts')
  const space = await membership(db, manager, path)
  assert.equal(space.status, 'draft')
  assert.equal(await channelPathOf(db, space.id, 'general'), path)
  assert.deepEqual(await publicChannels(db, space.id), ['general'])
  assert.equal(await readableChannel(db, path, manager, { organizationId: space.id }), null)
})

test('two spaces open a channel with the same name, and each person reads only theirs', async () => {
  const aurora = await createPilot(db)
  const borealis = await createPilot(db, 'Borealis', 'mario', 'alba')
  const first = await open(aurora.space, 'copy', { userId: aurora.customer.userId, isPrivate: false })
  const second = await open(borealis.space, 'copy', { userId: borealis.customer.userId, isPrivate: false })
  assert.notEqual(first.path, second.path)
  const read = await channelAccess(db, aurora.customer.userId, { organizationId: aurora.space.id })
  assert.deepEqual(names(read), ['copy', 'general'])
  assert.deepEqual(read.named('copy'), { path: first.path, name: 'copy', isPrivate: false, space: aurora.path })
  assert.deepEqual(read.at(first.path), read.named('copy'))
  assert.deepEqual([...read.allowed].toSorted(), [aurora.path, first.path].toSorted())
  assert.equal(read.canRead(second.path), false)
  assert.throws(() => read.at(second.path))
  const elsewhere = await channelAccess(db, aurora.customer.userId, { organizationId: borealis.space.id })
  assert.deepEqual(elsewhere.channels, [])
  assert.equal(await readableChannel(db, second.path, aurora.customer.userId, { organizationId: borealis.space.id }), null)
})

test('reading the access again only narrows it', async () => {
  const reader = await createMember(db, 'reader')
  const kept = await open(INTERNAL_SPACE, 'stays', { userId: reader, isPrivate: true })
  const left = await open(INTERNAL_SPACE, 'left', { userId: reader, isPrivate: true })
  const closed = await open(INTERNAL_SPACE, 'closed', { userId: reader, isPrivate: false })
  const before = await channelAccess(db, reader, { organizationId: INTERNAL })
  assert.deepEqual(names(before), ['closed', 'general', 'left', 'stays'])
  await leaveChannel(db, left.path, reader)
  await archiveChannel(db, closed.path)
  await open(INTERNAL_SPACE, 'new', { userId: reader, isPrivate: false })
  const after = await before.recheck()
  assert.deepEqual(names(after), ['general', 'stays'])
  await joinChannel(db, left.path, reader)
  assert.deepEqual(names(await after.recheck()), ['general', 'stays'])
  assert.equal(after.canRead(kept.path), true)
})
